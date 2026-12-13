// The library build substitutes the exact scoped CSS emitted by Vite. This
// branch is eliminated from published bundles, which never inspect host CSS.
declare const __FILE_VIEWER_VUE3_CSS__: string

function sourceStyles(root: Document | ShadowRoot, scopeId?: string): string {
  // In source builds Vue already owns the document stylesheet (including HMR).
  if (!scopeId || !('host' in root)) return ''
  const marker = `[${scopeId}]`
  const scopeToken = scopeId.replace(/^data-v-/, '')
  const rules = new Set<string>()
  Array.from(root.ownerDocument.styleSheets).forEach(sheet => {
    try {
      Array.from(sheet.cssRules).forEach(rule => {
        const cssText = rule.cssText
        if (cssText.includes(marker) || cssText.includes(scopeToken)) {
          rules.add(cssText)
        }
      })
    } catch {
      // Cross-origin host stylesheets are intentionally ignored. Component
      // styles emitted by the consumer's bundler are always same-origin.
    }
  })
  return Array.from(rules).join('\n')
}

export function installViewerStyles(root: Document | ShadowRoot, placement: 'shell' | 'light', scopeId?: string) {
  const owner = 'head' in root ? root : root.ownerDocument
  const target = 'head' in root ? root.head : root
  if (placement === 'light' && target.querySelector('style[data-file-viewer-style="true"]')) return

  const css = typeof __FILE_VIEWER_VUE3_CSS__ === 'string'
    ? __FILE_VIEWER_VUE3_CSS__
    : sourceStyles(root, scopeId)
  if (!css) return

  const style = owner.createElement('style')
  if (placement === 'shell') style.dataset.fileViewerVue3ShadowStyle = 'component'
  else style.dataset.fileViewerStyle = 'true'
  style.textContent = css
  target.appendChild(style)
}

export function installLightDomStyles(element: HTMLElement, scopeId?: string) {
  const root = element.getRootNode()
  // instanceof checks against the outer window fail inside an iframe.
  const target = root.nodeType === 11 && 'host' in root ? root as ShadowRoot : element.ownerDocument
  installViewerStyles(target, 'light', scopeId)
}
