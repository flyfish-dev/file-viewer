import { clampWordScale, isPositiveFinite, readWordFitViewport } from './wordViewport.js'
import { defaultMsDocCss, parseMsDocToHtml, sanitizeMsDocHtml } from '@file-viewer/doc'

import {
  applyPrintPageSize,
  buildPrintPageStyle,
  createFileViewerZoomChangeEmitter as createZoomChangeEmitter,
  formatCssPixels,
  registerFileViewerZoomProvider,
  resolveFileViewerFitScale,
  unregisterFileViewerZoomProvider,
  type FileRenderContext,
  type FileViewerFitRequest,
  type FileViewerFitResult,
  type FileViewerRenderedInstance as AppWrapper,
  type FileViewerZoomState,
} from '@file-viewer/core'

const MSDOC_PAGE_SIZE = {
  width: 794,
  height: 1123
}
const MSDOC_MIN_SCALE = 0.24
const MSDOC_MAX_SCALE = 3
const MSDOC_ZOOM_STEP = 0.15

const WORD_PAGE_CSS = `
.msdoc-stage{
  box-sizing:border-box;
  min-height:100%;
  padding:32px 24px 48px;
  background:var(--file-viewer-render-surface-background,#ececec);
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:24px;
}
.msdoc-page{
  width:min(100%,794px);
  box-sizing:border-box;
}
.msdoc-page > .msdoc-root{
  box-sizing:border-box;
  width:100%;
  max-width:none;
  min-height:1123px;
  padding:clamp(24px,7%,96px) clamp(20px,6%,88px);
  background:#fff;
  border:1px solid #d9d9d9;
  box-shadow:0 1px 3px rgba(0,0,0,0.08), 0 12px 32px rgba(0,0,0,0.12);
  overflow-wrap:anywhere;
}
/* 表格不能沿用正文的 anywhere 断词，否则旧 DOC 的列宽和单元格内容会被过度压缩。 */
.msdoc-page .msdoc-table{
  display:table;
  width:auto;
  max-width:100%;
  table-layout:fixed;
  border-collapse:collapse;
  border-spacing:0;
}
.msdoc-page .msdoc-table tbody,
.msdoc-page .msdoc-table tr{
  width:auto;
}
.msdoc-page .msdoc-cell{
  min-width:1.5em;
  padding:4px 6px;
  vertical-align:top;
  word-break:normal;
  overflow-wrap:normal;
  white-space:normal;
}
.msdoc-page .msdoc-cell .msdoc-paragraph{
  margin:0 0 4px;
  word-break:normal;
  overflow-wrap:break-word;
}
.msdoc-page .msdoc-cell .msdoc-paragraph:last-child{
  margin-bottom:0;
}
.msdoc-page .msdoc-cell span{
  white-space:normal;
}
.msdoc-page .msdoc-page-break{
  display:none;
}
[data-viewer-theme='dark'] .msdoc-stage{
  background:var(--file-viewer-render-surface-background,#111827);
}
[data-viewer-theme='dark'] .msdoc-page > .msdoc-root{
  color-scheme:dark;
  background:#161b22;
  border-color:rgba(139,148,158,.24);
  color:#e6edf3;
  box-shadow:0 18px 44px rgba(0,0,0,.36);
}
[data-viewer-theme='dark'] .msdoc-page > .msdoc-root span[style*='color:#000000']{
  color:#e6edf3!important;
}
[data-viewer-theme='dark'] .msdoc-page .msdoc-link{
  color:#58a6ff;
}
[data-viewer-theme='dark'] .msdoc-page .msdoc-attachment{
  border-color:rgba(139,148,158,.3);
  background:#21262d;
  color:#58a6ff;
}
@media (prefers-color-scheme:dark){
  [data-viewer-theme='system'] .msdoc-stage{
    background:var(--file-viewer-render-surface-background,#111827);
  }
  [data-viewer-theme='system'] .msdoc-page > .msdoc-root{
    color-scheme:dark;
    background:#161b22;
    border-color:rgba(139,148,158,.24);
    color:#e6edf3;
    box-shadow:0 18px 44px rgba(0,0,0,.36);
  }
  [data-viewer-theme='system'] .msdoc-page > .msdoc-root span[style*='color:#000000']{
    color:#e6edf3!important;
  }
  [data-viewer-theme='system'] .msdoc-page .msdoc-link{
    color:#58a6ff;
  }
  [data-viewer-theme='system'] .msdoc-page .msdoc-attachment{
    border-color:rgba(139,148,158,.3);
    background:#21262d;
    color:#58a6ff;
  }
}
@media (max-width: 860px){
  .msdoc-stage{
    padding:16px 12px 24px;
    gap:16px;
  }
  .msdoc-page{
    width:100%;
  }
  .msdoc-page > .msdoc-root{
    min-height:auto;
    padding:24px 20px;
    box-shadow:none;
  }
}
`

const MSDOC_ZOOM_CSS = `
.msdoc-zoom-viewer{
  box-sizing:border-box;
  height:100%;
  overflow:auto;
  background:var(--file-viewer-render-surface-background,#ececec);
}
[data-viewer-theme='dark'] .msdoc-zoom-viewer{
  background:var(--file-viewer-render-surface-background,#111827);
}
@media (prefers-color-scheme:dark){
  [data-viewer-theme='system'] .msdoc-zoom-viewer{
    background:var(--file-viewer-render-surface-background,#111827);
  }
}
.msdoc-zoom-viewer .msdoc-stage{
  min-width:max-content;
}
.msdoc-zoom-viewer .msdoc-page{
  position:relative;
  max-width:none;
  overflow:visible;
}
.msdoc-zoom-viewer .msdoc-page > .msdoc-root{
  position:absolute;
  top:0;
  left:50%;
  width:${MSDOC_PAGE_SIZE.width}px;
  max-width:none;
  margin:0;
  transform-origin:top center;
}
`

const getTargetWindow = (target: HTMLDivElement) => {
  return target.ownerDocument.defaultView
}

type WordLayoutPages = Array<{ width: number; height: number; html: string }>

function wrapAsWordPages(targetWindow: Window, html: string, layoutPages?: WordLayoutPages) {
  const doc = targetWindow.document
  const stage = doc.createElement('div')
  stage.className = 'msdoc-stage'
  const newPage = (size?: WordLayoutPages[number]) => {
    const page = doc.createElement('section')
    page.className = 'msdoc-page'
    const root = doc.createElement('div')
    root.className = 'msdoc-root'
    if (size) {
      page.dataset.msdocPageWidth = String(size.width)
      page.dataset.msdocPageHeight = String(size.height)
      root.style.width = `${size.width}px`
      root.style.minHeight = `${size.height}px`
      root.style.padding = '0'
    }
    page.append(root)
    stage.append(page)
    return root
  }
  if (layoutPages?.length && layoutPages.every(page => isPositiveFinite(page.width) && isPositiveFinite(page.height))) {
    for (const page of layoutPages) newPage(page).append(sanitizeMsDocHtml(page.html, targetWindow))
    return stage
  }

  // Work on sanitized blocks. Splitting an HTML string at an in-cell mark
  // closes the wrong element and can put an entire page inside the cell.
  let root = newPage()
  const content = sanitizeMsDocHtml(html, targetWindow)
  for (const node of Array.from(content.childNodes)) {
    if (node.nodeType !== 1) {
      root.append(node)
      continue
    }
    const block = node as HTMLElement
    if (block.style.breakBefore === 'page' && root.hasChildNodes()) root = newPage()
    if (block.classList.contains('msdoc-paragraph')) {
      for (const marker of Array.from(block.querySelectorAll('.msdoc-page-break'))) {
        const range = doc.createRange()
        range.setStart(block, 0)
        range.setEndBefore(marker)
        const prefix = block.cloneNode(false) as HTMLElement
        prefix.append(range.extractContents())
        if (prefix.hasChildNodes()) root.append(prefix)
        marker.remove()
        root = newPage()
      }
      if (!block.hasChildNodes()) continue
    }
    root.append(block)
  }
  return stage
}

function authoredPageSize(page: HTMLElement) {
  const width = Number(page.dataset.msdocPageWidth), height = Number(page.dataset.msdocPageHeight)
  return isPositiveFinite(width) && isPositiveFinite(height) ? { width, height } : MSDOC_PAGE_SIZE
}

function prepareMsDocCloneForExport(target: HTMLDivElement) {
  const clone = target.cloneNode(true) as HTMLElement
  clone.classList.remove('msdoc-zoom-viewer')
  clone.querySelectorAll('style[data-msdoc-zoom]').forEach(style => style.remove())
  clone.querySelectorAll<HTMLElement>('.msdoc-stage, .msdoc-page, .msdoc-root').forEach(node => {
    node.style.height = 'auto'
    node.style.maxHeight = 'none'
    node.style.overflow = 'visible'
    node.style.transform = 'none'
  })

  clone.querySelectorAll<HTMLElement>('.msdoc-page').forEach((page, index) => {
    const pageSize = authoredPageSize(page)
    page.dataset.viewerPrintPageIndex = String(index)
    applyPrintPageSize(page, pageSize, { heightMode: 'min' })
    page.style.position = 'relative'
    page.style.width = formatCssPixels(pageSize.width)
    page.style.maxWidth = 'none'
    page.style.margin = '0 auto 18px'

    const root = page.querySelector<HTMLElement>('.msdoc-root')
    if (!root) {
      return
    }

    root.style.position = 'relative'
    root.style.top = 'auto'
    root.style.left = 'auto'
    root.style.width = formatCssPixels(pageSize.width)
    root.style.maxWidth = 'none'
    root.style.minHeight = formatCssPixels(pageSize.height)
    root.style.height = 'auto'
    root.style.transform = 'none'
    root.style.transformOrigin = 'top left'
    root.style.boxShadow = 'none'
    root.style.border = '0'
    root.style.overflow = 'visible'
  })

  return clone.innerHTML
}

function buildMsDocPrintStyle(target: HTMLDivElement) {
  const page = target.querySelector<HTMLElement>('.msdoc-page')
  const pageSize = page ? authoredPageSize(page) : MSDOC_PAGE_SIZE
  return buildPrintPageStyle({
    selector: '.viewer-export-content .msdoc-page',
    width: pageSize.width,
    height: pageSize.height,
    heightMode: 'min'
  })
}

function makeMsDocResponsive(target: HTMLDivElement) {
  const pages = Array.from(target.querySelectorAll<HTMLElement>('.msdoc-page'))
  if (!pages.length) {
    return () => {}
  }

  target.classList.add('msdoc-zoom-viewer')
  const view = getTargetWindow(target)
  const ResizeObserverCtor = view?.ResizeObserver
  const style = target.ownerDocument.createElement('style')
  style.dataset.msdocZoom = 'true'
  style.textContent = MSDOC_ZOOM_CSS
  target.prepend(style)

  const zoomEmitter = createZoomChangeEmitter()
  let resizeFrame = 0
  let userZoom = 1
  let currentScale = 1
  let currentFitScale = 1

  const clampScale = (scale: number) => {
    return clampWordScale(scale, MSDOC_MIN_SCALE, MSDOC_MAX_SCALE)
  }

  const applyResponsiveLayout = () => {
    let firstScale = currentScale
    let firstFitScale = currentFitScale
    let measured = false

    pages.forEach(page => {
      const root = page.querySelector<HTMLElement>('.msdoc-root')
      if (!root) {
        return
      }

      const pageSize = authoredPageSize(page)
      const rootWidth = root.offsetWidth || pageSize.width
      const rootHeight = Math.max(root.scrollHeight, root.offsetHeight, pageSize.height)
      const availableWidth = Math.max(target.clientWidth - 48, 120)
      const fitScale = Math.min(1, Math.max(MSDOC_MIN_SCALE, availableWidth / rootWidth))
      const scale = clampScale(fitScale * userZoom)

      if (!measured) {
        firstScale = scale
        firstFitScale = fitScale
        measured = true
      }

      root.style.transform = `translateX(-50%) scale(${scale})`
      page.style.width = `${Math.ceil(Math.max(rootWidth * scale, 120))}px`
      page.style.height = `${Math.ceil(rootHeight * scale)}px`
    })

    if (!measured) {
      return
    }

    currentScale = firstScale
    currentFitScale = firstFitScale
    zoomEmitter.emit()
  }

  const resize = () => {
    if (!view) {
      applyResponsiveLayout()
      return
    }

    view.cancelAnimationFrame(resizeFrame)
    resizeFrame = view.requestAnimationFrame(() => {
      applyResponsiveLayout()
    })
  }

  const getZoomState = (): FileViewerZoomState => ({
    scale: currentScale,
    label: `${Math.round(currentScale * 100)}%`,
    canZoomIn: currentScale < MSDOC_MAX_SCALE,
    canZoomOut: currentScale > MSDOC_MIN_SCALE,
    canReset: userZoom !== 1,
    minScale: MSDOC_MIN_SCALE,
    maxScale: MSDOC_MAX_SCALE
  })

  const setUserZoom = (nextZoom: number) => {
    if (!isPositiveFinite(nextZoom)) return getZoomState()
    // A narrow viewport may require a multiplier greater than six to reach
    // the advertised 300% scale. Only the final rendered scale is bounded.
    userZoom = nextZoom
    view?.cancelAnimationFrame(resizeFrame)
    applyResponsiveLayout()
    return getZoomState()
  }

  const setAbsoluteScale = (scale: number) => {
    if (!isPositiveFinite(scale)) return getZoomState()
    return setUserZoom(clampScale(scale) / currentFitScale)
  }

  const readFitPageSize = () => {
    const root = pages[0]?.querySelector<HTMLElement>('.msdoc-root')
    if (!root?.offsetWidth || !root.offsetHeight) return null
    return {
      width: root.offsetWidth,
      height: Math.max(root.scrollHeight, root.offsetHeight)
    }
  }

  const fitDoc = (request: FileViewerFitRequest): FileViewerFitResult => {
    const pageSize = readFitPageSize()
    const viewport = readWordFitViewport(target, request)
    if (!pageSize || !viewport) {
      return {
        applied: false,
        mode: request.mode,
        resize: request.resize,
        source: request.source,
        reason: 'unmeasurable',
        provider: 'zoom'
      }
    }
    const mode = request.mode === 'auto' ? 'width' : request.mode
    const scale = resolveFileViewerFitScale({
      mode,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      contentWidth: pageSize.width,
      contentHeight: pageSize.height,
      currentScale,
      minScale: request.minScale ?? MSDOC_MIN_SCALE,
      maxScale: request.maxScale ?? MSDOC_MAX_SCALE
    })

    if (!scale || !isPositiveFinite(scale)) {
      return {
        applied: false,
        mode: request.mode,
        resize: request.resize,
        source: request.source,
        reason: 'unmeasurable',
        provider: 'zoom'
      }
    }

    const state = setAbsoluteScale(scale)
    return {
      applied: true,
      mode: request.mode,
      resize: request.resize,
      scale: state.scale,
      source: request.source,
      provider: 'zoom'
    }
  }

  target.dataset.viewerZoomProvider = 'doc'
  registerFileViewerZoomProvider(target, {
    zoomIn: () => setUserZoom((currentScale + MSDOC_ZOOM_STEP) / Math.max(currentFitScale, 0.01)),
    zoomOut: () => setUserZoom((currentScale - MSDOC_ZOOM_STEP) / Math.max(currentFitScale, 0.01)),
    resetZoom: () => setUserZoom(1),
    setZoom: setAbsoluteScale,
    fit: fitDoc,
    getState: getZoomState,
    subscribe: zoomEmitter.subscribe
  })

  const observer = ResizeObserverCtor ? new ResizeObserverCtor(resize) : null
  observer?.observe(target)
  pages.forEach(page => {
    const root = page.querySelector<HTMLElement>('.msdoc-root')
    if (root) {
      observer?.observe(root)
    }
  })
  applyResponsiveLayout()

  return () => {
    view?.cancelAnimationFrame(resizeFrame)
    observer?.disconnect()
    unregisterFileViewerZoomProvider(target)
    style.remove()
    target.classList.remove('msdoc-zoom-viewer')
  }
}

/**
 * 渲染 doc 文件
 */
export default async function render(buffer: ArrayBuffer, target: HTMLDivElement, context?: FileRenderContext): Promise<AppWrapper> {
  const rendered = await parseMsDocToHtml(buffer, {
    renderOptions: {
      reviewMode: context?.options?.docx?.reviewMode ?? 'all',
      css: defaultMsDocCss(),
      externalLinkPolicy: context?.options?.docx?.externalLinkPolicy ?? 'block',
      externalResourcePolicy: context?.options?.docx?.externalResourcePolicy ?? 'block'
    }
  })

  return mountWordDocument(rendered, target, context)
}

/** Shared page, zoom, export and cleanup boundary for legacy Word containers. */
export function mountWordDocument(
  rendered: { html: string; css: string; layoutPages?: WordLayoutPages }, target: HTMLDivElement, context?: FileRenderContext
): AppWrapper {
  const targetWindow = target.ownerDocument.defaultView
  if (!targetWindow) {
    throw new Error('The DOC target must belong to a browser document')
  }
  const style = target.ownerDocument.createElement('style')
  style.dataset.msdoc = ''
  style.textContent = `${rendered.css}\n${WORD_PAGE_CSS}`
  target.replaceChildren(style, wrapAsWordPages(targetWindow, rendered.html, rendered.layoutPages))
  const disposeResponsive = makeMsDocResponsive(target)
  context?.registerExportAdapter?.({
    includeDocumentStyles: false,
    getPrintMaskPages: () => Array.from(target.querySelectorAll<HTMLElement>('.msdoc-page')),
    printStyle: () => buildMsDocPrintStyle(target),
    toHtml: () => prepareMsDocCloneForExport(target)
  })
  context?.registerThumbnailAdapter?.({
    getTarget: () => target.querySelector('.msdoc-page') || target
  })

  return {
    $el: target,
    unmount() {
      context?.registerExportAdapter?.(null)
      context?.registerThumbnailAdapter?.(null)
      disposeResponsive()
      target.replaceChildren()
    }
  }
}
