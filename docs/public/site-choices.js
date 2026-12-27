// Shared by the static product site and the Next documentation site.
// This local preference is an extra gate, not a TCF consent string or a CMP.
;(() => {
  if (document.getElementById('fv-choices')) return
  const publisher = document.querySelector('meta[name="google-adsense-account"]')?.content
  const key = 'fv-ad-choice-v1'
  const zh = document.documentElement.lang.startsWith('zh')
  const privacy = (location.hostname === 'doc.file-viewer.app' || document.querySelector('[data-docs-privacy]')
    ? 'https://file-viewer.app' : '') + (zh ? '/privacy/' : '/en/privacy/')
  const params = new URLSearchParams(location.search)
  const preview = params.get('fc') === 'alwaysshow'
  const inspect = preview && params.get('cmpdebug') === '1'
  const text = zh ? {
    title: '广告与 Cookie', privacy: '隐私政策', no: '拒绝', yes: '允许', close: '关闭',
    body: '如果您允许，Google 和合作伙伴可以用 Cookie 和设备信息展示广告、统计效果。Google 可能会另行征求您的同意。拒绝也能正常阅读。',
    manage: '打开 Google 隐私设置', retry: '重试', loading: '正在加载 Google 隐私设置…',
    unavailable: 'Google 隐私设置加载失败。广告仍然关闭，您可以稍后重试。',
    inactive: 'Google 暂未提供隐私弹窗。本次预览不会加载广告。',
    declined: '您没有同意使用广告 Cookie，本站不会加载广告。'
  } : {
    title: 'Advertising cookies', privacy: 'Privacy policy', no: 'Decline', yes: 'Allow', close: 'Close',
    body: 'If you allow ads, Google and its partners can use cookies and device information to show ads and measure their performance. Google may ask for your consent separately. You can decline and keep reading.',
    manage: 'Open Google privacy settings', retry: 'Try again', loading: 'Loading Google privacy settings…',
    unavailable: 'Google privacy settings couldn’t load. Ads are off. You can try again later.',
    inactive: 'Google hasn’t provided a consent message. Ads are off in this preview.',
    declined: 'You declined advertising cookies. Ads are off.'
  }
  const sheet = document.createElement('style')
  sheet.textContent = `
    #fv-choices{position:fixed;inset:auto auto max(16px,env(safe-area-inset-bottom)) 16px;z-index:2147483600;
      width:min(400px,calc(100% - 32px));max-height:76vh;overflow:auto;box-sizing:border-box;
      font:14px/1.6 system-ui,sans-serif;color:#193733;background:#fff;border:1px solid #bdd6d0;
      box-shadow:0 10px 40px #102e3521;border-radius:16px;padding:18px;text-align:start}
    #fv-choices[hidden],#fv-choices [hidden],#fv-choices [role=status]:empty{display:none}
    #fv-choices strong{font-size:16px}
    #fv-choices p{margin:8px 0 14px;color:inherit;font:inherit}
    #fv-choices a{font:inherit;text-decoration:underline;color:inherit;white-space:nowrap}
    #fv-choices div{display:flex;gap:12px}
    #fv-choices button{font:600 14px/1.3 system-ui,sans-serif;color:inherit;cursor:pointer;border:1px solid #65968c;border-radius:9px;flex:1;padding:10px;background:transparent}
    #fv-choices button:hover{background:#76beaa22}
    #fv-choices button[value=manage]{margin-top:10px;width:100%;border:0;text-decoration:underline}
    #fv-choices [aria-label]{position:absolute;top:9px;right:9px;padding:6px 10px;border:0;font-size:18px}
    :root:is(.dark,[data-theme=dark]) #fv-choices{background:#10282d;color:#edfff9;border-color:#3a615a}
    @media(prefers-color-scheme:dark){:root:not(.light,[data-theme=light]) #fv-choices{background:#10282d;color:#edfff9;border-color:#3a615a}}
  `
  const box = document.createElement('aside')
  box.id = 'fv-choices'
  box.hidden = true
  box.setAttribute('aria-labelledby', 'fv-choice-title')
  box.innerHTML = `<strong id="fv-choice-title">${text.title}</strong>
    <p>${text.body} <a href="${privacy}#cookies">${text.privacy}</a></p>
    <p role="status"></p>
    <div><button type="button" value="no">${text.no}</button><button type="button" value="yes">${text.yes}</button></div>
    <button type="button" value="manage" hidden>${text.manage}</button>
    <button type="button" value="close" aria-label="${text.close}">×</button>`
  const status = box.querySelector('[role=status]')
  const manage = box.querySelector('[value=manage]')
  const allow = box.querySelector('[value=yes]')
  document.head.append(sheet)
  document.body.append(box)
  let opener
  let choice
  let started = false
  let failed = false
  let retryDownload
  let ad
  try { choice = localStorage.getItem(key) } catch { /* No persisted permission. */ }

  // This one-shot flag restores the panel, never permission. Only a saved
  // affirmative choice can restart an initialized CMP on a fresh document.
  const retryKey = 'fv-cmp-retry-ui'
  let retrying = false
  if (!preview && choice === 'yes') {
    try {
      retrying = sessionStorage.getItem(retryKey) === '1'
      if (retrying) sessionStorage.removeItem(retryKey)
    } catch { /* The settings button remains available without storage. */ }
  }

  function updateAds(permitted) {
    if (choice !== 'yes' || preview || failed) return
    if (!permitted) {
      if (ad) location.reload()
      return
    }
    if (ad || document.querySelector('script[src*="/pagead/js/adsbygoogle.js"]')) return
    ad = document.createElement('script')
    ad.async = true
    ad.crossOrigin = 'anonymous'
    ad.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(publisher)
    document.head.append(ad)
  }

  // Bootstrap the published Google message independently of ad delivery.
  // An API-ready callback alone is never a user's decision.
  function startConsent(interactive = false) {
    if (!publisher || choice !== 'yes' || started || window.top !== window) return
    started = true
    let timer
    let scriptState = 'pending'
    let apiReady = false
    // Optional, local-only diagnostics for a forced preview. Don't expose
    // request URLs, cookie values, consent strings or publisher identifiers.
    function diagnose(reason, data) {
      if (!inspect) return
      const diagnostic = document.createElement('span')
      diagnostic.style.cssText = 'display:block;color:inherit;margin-top:6px;white-space:normal;overflow-wrap:anywhere;font:12px/1.5 monospace'
      const render = value => {
        const display = value?.displayStatus
        const gdpr = value?.gdprApplies
        // The timing entry need not exist yet during the script's own callback.
        const seen = reason === 'timeout' && window.performance?.getEntriesByType?.('resource')
          .some(resource => resource.name.startsWith('https://fundingchoicesmessages.google.com/f/'))
        diagnostic.textContent = [
          reason, 'script=' + (apiReady ? 'loaded' : scriptState), 'api=' + (apiReady ? 'ready' : 'waiting'),
          ...(reason === 'timeout' ? ['messageTiming=' + (seen ? 'seen' : 'unknown')] : []),
          'displayStatus=' + (['disabled', 'hidden', 'visible'].includes(display) ? display : 'unknown'),
          'gdprApplies=' + (typeof gdpr === 'boolean' ? gdpr : 'unknown')
        ].join(' ')
      }
      render(data)
      status.append(diagnostic)
      try {
        window.__tcfapi?.('ping', 2, result => { if (result) render(result) })
      } catch { /* A broken API cannot change the decision. */ }
    }
    function waitForMessage() {
      failed = false
      retryDownload = undefined
      status.textContent = text.loading
      allow.disabled = retrying
      if (retrying) box.hidden = false
      timer = setTimeout(() => unavailable('timeout'), 10000)
    }
    function unavailable(reason = 'api-error') {
      clearTimeout(timer)
      if (failed || choice !== 'yes') return
      failed = true
      status.textContent = text.unavailable
      diagnose(reason)
      allow.disabled = false
      allow.textContent = text.retry
      manage.hidden = true
      if (interactive || preview || retrying) box.hidden = false
      if (ad) location.reload()
    }
    function finishWait() {
      clearTimeout(timer)
      allow.disabled = false
      allow.textContent = text.yes
      if (retrying) box.hidden = true
      retrying = false
    }
    function onConsent(data, success) {
      if (failed || choice !== 'yes') return
      if (!success || !data || data.cmpStatus === 'error') return unavailable()
      if (data.eventStatus === 'cmpuishown') {
        finishWait()
        status.textContent = ''
        box.hidden = true
        return
      }
      if (data.cmpStatus !== 'loaded') return
      if (data.gdprApplies === false) {
        finishWait()
        status.textContent = preview ? text.inactive : ''
        if (preview) {
          failed = true
          diagnose('inactive', data)
          allow.textContent = text.retry
          box.hidden = false
        } else updateAds(true)
        return
      }
      if (data.gdprApplies !== true) return
      if (!['tcloaded', 'useractioncomplete'].includes(data.eventStatus)) return
      finishWait()
      manage.hidden = typeof window.googlefc.showRevocationMessage !== 'function'
      // Purpose 1 (device storage) and Google Advertising Products (vendor 755).
      // Google evaluates the full TCF record for any further processing.
      const allowed = data.purpose?.consents?.[1] === true && data.vendor?.consents?.[755] === true
      status.textContent = allowed ? '' : text.declined
      updateAds(allowed)
    }
    const fc = window.googlefc = window.googlefc || {}
    waitForMessage()
    fc.callbackQueue = fc.callbackQueue || []
    fc.callbackQueue.push({
      CONSENT_API_READY() {
        if (failed || choice !== 'yes' || apiReady) return
        apiReady = true
        if (typeof window.__tcfapi !== 'function') return unavailable()
        try { window.__tcfapi('addEventListener', 2, onConsent) } catch { unavailable() }
      }
    })
    function download() {
      if (document.querySelector('script[src^="https://fundingchoicesmessages.google.com/i/"]')) return
      scriptState = 'pending'
      const tag = document.createElement('script')
      tag.async = true
      tag.src = 'https://fundingchoicesmessages.google.com/i/' + encodeURIComponent(publisher.replace(/^ca-/, ''))
      tag.onload = () => { scriptState = 'loaded' }
      tag.onerror = () => {
        scriptState = 'error'
        tag.remove()
        // A failed download has not run. Reuse the one registered callback.
        retryDownload = () => {
          waitForMessage()
          download()
        }
        unavailable('download-error')
      }
      document.head.append(tag)
    }
    download()
  }
  function dismiss() {
    box.hidden = true
    opener?.focus()
  }
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-cookie-settings]')
    if (!trigger) return
    event.preventDefault()
    opener = trigger
    box.hidden = false
    box.querySelector('button').focus()
  })
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss()
  })
  box.addEventListener('click', event => {
    const action = event.target.closest('button')?.value
    if (!action) return
    dismiss()
    if (action === 'close') return
    if (action === 'manage') {
      if (choice === 'yes' && !manage.hidden) window.googlefc?.showRevocationMessage?.()
      return
    }
    if (action === 'yes' && failed) {
      if (choice !== 'yes') return location.reload()
      retrying = true
      if (retryDownload) return retryDownload()
      // Never insert a second copy of an SDK that may already be running.
      if (!preview) {
        try { sessionStorage.setItem(retryKey, '1') } catch { /* No permission is inferred. */ }
      }
      return location.reload()
    }
    const revoke = choice === 'yes' && action === 'no'
    choice = action
    if (!preview) {
      try { localStorage.setItem(key, choice) } catch { /* This page only. */ }
    }
    if (revoke && publisher && !preview) location.reload()
    else startConsent(true)
  })
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return
    const revoke = choice === 'yes' && event.newValue !== 'yes'
    choice = event.newValue
    box.hidden = true
    if (revoke && publisher) location.reload()
    else startConsent()
  })
  if (publisher && choice !== 'yes' && choice !== 'no') box.hidden = false
  startConsent(retrying)
})()
