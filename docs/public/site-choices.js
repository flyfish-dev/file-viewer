// Shared by the static product site and the Next documentation site.
// This local preference is an extra gate, not a TCF consent string or a CMP.
;(() => {
  if (document.getElementById('fv-choices')) return
  const publisher = document.querySelector('meta[name="google-adsense-account"]')?.content
  const key = 'fv-ad-choice-v1'
  const zh = document.documentElement.lang.startsWith('zh')
  const privacy = (location.hostname === 'doc.file-viewer.app' || document.querySelector('[data-docs-privacy]')
    ? 'https://file-viewer.app' : '') + (zh ? '/privacy/' : '/en/privacy/')
  const text = zh
    ? ['广告与 Cookie', '选择允许后，Google 及其合作伙伴可以用 Cookie 和设备信息展示广告、统计广告效果。选择拒绝也能继续使用本站。', '隐私政策', '拒绝', '允许', '关闭']
    : ['Advertising cookies', 'If you allow ads, Google and its partners can use cookies and device information to show ads and measure how they perform. You can decline and keep using this site.', 'Privacy policy', 'Decline', 'Allow', 'Close']
  const sheet = document.createElement('style')
  sheet.textContent = `
    #fv-choices{position:fixed;inset:auto auto max(16px,env(safe-area-inset-bottom)) 16px;z-index:2147483600;
      width:min(400px,calc(100% - 32px));max-height:76vh;overflow:auto;box-sizing:border-box;
      font:14px/1.6 system-ui,sans-serif;color:#193733;background:#fff;border:1px solid #bdd6d0;
      box-shadow:0 10px 40px #102e3521;border-radius:16px;padding:18px;text-align:start}
    #fv-choices[hidden]{display:none}
    #fv-choices strong{font-size:16px}
    #fv-choices p{margin:8px 0 14px;color:inherit;font:inherit}
    #fv-choices a{font:inherit;text-decoration:underline;color:inherit;white-space:nowrap}
    #fv-choices div{display:flex;gap:12px}
    #fv-choices button{font:600 14px/1.3 system-ui,sans-serif;color:inherit;cursor:pointer;border:1px solid #65968c;border-radius:9px;flex:1;padding:10px;background:transparent}
    #fv-choices button:hover{background:#76beaa22}
    #fv-choices [aria-label]{position:absolute;top:9px;right:9px;padding:6px 10px;border:0;font-size:18px}
    :root:is(.dark,[data-theme=dark]) #fv-choices{background:#10282d;color:#edfff9;border-color:#3a615a}
    @media(prefers-color-scheme:dark){:root:not(.light,[data-theme=light]) #fv-choices{background:#10282d;color:#edfff9;border-color:#3a615a}}
  `
  const box = document.createElement('aside')
  box.id = 'fv-choices'
  box.hidden = true
  box.setAttribute('aria-labelledby', 'fv-choice-title')
  box.innerHTML = `<strong id="fv-choice-title">${text[0]}</strong>
    <p>${text[1]} <a href="${privacy}#cookies">${text[2]}</a></p>
    <div><button type="button" value="no">${text[3]}</button><button type="button" value="yes">${text[4]}</button></div>
    <button type="button" value="close" aria-label="${text[5]}">×</button>`
  document.head.append(sheet)
  document.body.append(box)
  let opener
  let choice
  try { choice = localStorage.getItem(key) } catch { /* No persisted permission. */ }
  function loadAds() {
    if (!publisher || choice !== 'yes' || document.querySelector('script[src*="/pagead/js/adsbygoogle.js"]')) return
    const tag = document.createElement('script')
    tag.async = true
    tag.crossOrigin = 'anonymous'
    tag.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(publisher)
    document.head.append(tag)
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
    const revoke = choice === 'yes' && action === 'no'
    choice = action
    try { localStorage.setItem(key, choice) } catch { /* This page only. */ }
    if (revoke && publisher) location.reload()
    else loadAds()
  })
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return
    const revoke = choice === 'yes' && event.newValue !== 'yes'
    choice = event.newValue
    box.hidden = true
    if (revoke && publisher) location.reload()
    else loadAds()
  })
  if (publisher && choice !== 'yes' && choice !== 'no') box.hidden = false
  loadAds()
})()
