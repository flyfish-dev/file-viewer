import { clampWordScale, isPositiveFinite, readWordFitViewport } from './wordViewport.js'
import { defaultMsDocCss, parseMsDocToHtml, sanitizeMsDocHtml, type MsDocParseResult } from '@file-viewer/doc'
import { addRunningStories } from './wordDocRunningStories.js'
import { captureDocPosition, docSheet, paginateDoc, trackDocPages, type DocSheet } from './wordDocPagination.js'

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
/* Preserve inline Word spacing. Body text needs more leading than dense table cells. */
.msdoc-page > .msdoc-root[data-msdoc-flow]{
  line-height:1.4;
}
.msdoc-page > .msdoc-root[data-msdoc-flow] > .msdoc-paragraph{
  line-height:1.5;
}
.msdoc-page > .msdoc-root[data-msdoc-flow] > :last-child,
.msdoc-page > .msdoc-root[data-msdoc-flow] > [data-msdoc-flow-end]{
  margin-bottom:0!important;
}
.msdoc-running-story{position:absolute;box-sizing:border-box;}
.msdoc-running-story > :first-child{margin-top:0;}
.msdoc-running-story > :last-child{margin-bottom:0;}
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
type WordDocument = {
  html: string
  css: string
  layoutPages?: WordLayoutPages
  headerFooterHtml?: string[]
  parsed?: Pick<MsDocParseResult, 'blocks' | 'pageSections' | 'headerFooters'>
}

function wrapAsWordPages(targetWindow: Window, rendered: WordDocument, paginate: boolean) {
  const { layoutPages, html, parsed } = rendered
  const doc = targetWindow.document
  const stage = doc.createElement('div')
  stage.className = 'msdoc-stage'
  // Running stories also belong to explicitly split pages. Disabling measured
  // pagination must not discard authored section identity or margins.
  const hasRunningSections = !!(parsed?.headerFooters && rendered.headerFooterHtml?.length && parsed.pageSections?.length)
  const useSections = paginate || hasRunningSections
  let activeSection: number | undefined = useSections ? parsed?.pageSections?.[0]?.headerFooterIndex : undefined
  let sheet = useSections ? docSheet(MSDOC_PAGE_SIZE) : undefined
  const newPage = (authored?: DocSheet) => {
    const size = authored ?? sheet
    const page = doc.createElement('section')
    page.className = 'msdoc-page'
    if (activeSection != null) page.dataset.msdocSection = String(activeSection)
    const root = doc.createElement('div')
    root.className = 'msdoc-root'
    if (size) {
      if (!authored) root.dataset.msdocFlow = ''
      page.dataset.msdocPageWidth = String(size.width)
      page.dataset.msdocPageHeight = String(size.height)
      root.style.width = size.width + 'px'
      root.style.minHeight = size.height + 'px'
      root.style.padding = size.padding
    }
    page.append(root)
    stage.append(page)
    return root
  }
  if (layoutPages?.length && layoutPages.every(page => isPositiveFinite(page.width) && isPositiveFinite(page.height))) {
    for (const page of layoutPages) newPage({ ...page, padding: '0' }).append(sanitizeMsDocHtml(page.html, targetWindow))
    return { stage, measure: false }
  }

  // Section indices refer to whole blocks. A review-mode merge can remove a paragraph
  // mark, so do not guess later section boundaries if the block counts disagree.
  // The host UI locale is not the language of the document. Inheriting it can
  // change fallback font metrics and page breaks when a user switches menus.
  if (paginate) stage.lang = ''
  const content = sanitizeMsDocHtml(html, targetWindow)
  const contentBlockCount = content.childNodes.length
  const sections = useSections ? parsed?.pageSections ?? [] : []
  const mapped = sections.length < 2 || parsed?.blocks.length === contentBlockCount
  if (!mapped) activeSection = undefined
  const starts = new Map(sections.map(row => [row.blockIndex, row]))
  if (starts.has(0)) sheet = docSheet(MSDOC_PAGE_SIZE, starts.get(0)?.section)
  let root = newPage()
  // Splitting an HTML string at an in-cell mark can put an entire page inside a cell.
  for (const [index, node] of Array.from(content.childNodes).entries()) {
    if (node.nodeType !== 1) {
      root.append(node)
      continue
    }
    const block = node as HTMLElement
    const entry = index && parsed?.blocks.length === contentBlockCount ? starts.get(index) : undefined
    if (entry) {
      const { section } = entry
      activeSection = entry.headerFooterIndex
      const next = docSheet(MSDOC_PAGE_SIZE, section)
      const different = next.width !== sheet?.width || next.height !== sheet.height || next.padding !== sheet.padding
      sheet = next
      // Only measured mode may split solely because of a geometry change.
      // In explicit-break mode, MS-DOC 2.9.235 permits a page boundary for the
      // new/even/odd page operands (2–4), not continuous or new-column breaks.
      // An incomplete or invalid SEPX cannot establish such a boundary.
      const authoredPageBreak = section.status !== 'invalid' && !section.budgetExceeded
        && (section.breakKind === 2 || section.breakKind === 3 || section.breakKind === 4)
      if (paginate ? different || section.breakKind !== 0 : authoredPageBreak) {
        if (!root.hasChildNodes()) root.parentElement?.remove()
        root = newPage()
      }
    }
    if (activeSection != null) block.dataset.msdocSection = String(activeSection)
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
  return { stage, measure: paginate }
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
  const pages = Array.from(target.querySelectorAll<HTMLElement>('.msdoc-stage > .msdoc-page'))
  const sizes = pages.map(authoredPageSize)
  // A named print page preserves orientation. Keep uncropped min-height output
  // for authored drawings and indivisible content taller than a sheet.
  const measured = pages.length > 0 && pages.every((page, index) => {
    const root = page.firstElementChild as HTMLElement | null
    return root?.hasAttribute('data-msdoc-flow') && root.scrollHeight <= Math.ceil(sizes[index].height)
  })
  return buildPrintPageStyle({
    selector: '.viewer-export-content .msdoc-page',
    ...(sizes[0] ?? MSDOC_PAGE_SIZE),
    pages: sizes,
    heightMode: measured ? 'fixed' : 'min'
  })
}

/** Fit oversized, loaded inline pictures in unscaled layout pixels. */
function fitInlineDocImages(page: HTMLElement, view: Window, fittedImages: WeakSet<HTMLImageElement>) {
  const root = page.firstElementChild as HTMLElement | null
  if (!root?.clientWidth) return

  const px = (value: string) => Number.parseFloat(value) || 0
  const rootStyle = view.getComputedStyle(root)
  const pageWidth = root.clientWidth - px(rootStyle.paddingLeft) - px(rootStyle.paddingRight)
  // scrollHeight already includes the oversized picture, so use authored paper geometry.
  const pageHeight = authoredPageSize(page).height - px(rootStyle.paddingTop) - px(rootStyle.paddingBottom)
  if (pageWidth <= 0 || pageHeight <= 0) return

  const boxes = new Map<HTMLElement, { width: number; positioned: boolean }>()
  const measure = (element: HTMLElement) => {
    let box = boxes.get(element)
    if (!box) {
      const css = view.getComputedStyle(element)
      box = {
        width: element.clientWidth - px(css.paddingLeft) - px(css.paddingRight),
        positioned: css.position === 'absolute' || css.position === 'fixed' || css.cssFloat === 'left' || css.cssFloat === 'right'
      }
      boxes.set(element, box)
    }
    return box
  }
  // Read all dimensions before writing styles to avoid a layout per picture.
  const changes: Array<{ image: HTMLImageElement; width: number; height: number }> = []
  for (const image of Array.from(root.querySelectorAll('img'))) {
    if (fittedImages.has(image) || !image.complete || !image.naturalWidth) continue
    const { offsetWidth: width, offsetHeight: height } = image
    if (!width || !height) continue
    fittedImages.add(image)
    if (measure(image).positioned) continue

    let available = pageWidth
    let inline = true
    for (let parent = image.parentElement; parent && parent !== root; parent = parent.parentElement) {
      const box = measure(parent)
      if (box.positioned) {
        inline = false
        break
      }
      if (box.width > 0 && parent.matches('p,h1,h2,h3,h4,h5,h6,td,th,.msdoc-layout-body')) {
        available = Math.min(available, box.width)
      }
    }
    const scale = Math.min(available / width, pageHeight / height)
    if (inline && scale < 1) changes.push({ image, width: width * scale, height: height * scale })
  }
  for (const { image, width, height } of changes) {
    image.style.setProperty('box-sizing', 'border-box', 'important')
    image.style.setProperty('min-width', '0', 'important')
    image.style.setProperty('min-height', '0', 'important')
    image.style.setProperty('width', formatCssPixels(width), 'important')
    image.style.setProperty('height', formatCssPixels(height), 'important')
  }
}

function makeMsDocResponsive(
  target: HTMLDivElement, stage: HTMLElement, measure: boolean, binary: boolean, fitImages: boolean, rendered: WordDocument
) {
  let pages = Array.from(stage.children) as HTMLElement[]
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
  const fittedImages = fitImages ? new WeakSet<HTMLImageElement>() : undefined
  let userZoom = 1
  let currentScale = 1
  let currentFitScale = 1

  const clampScale = (scale: number) => {
    return clampWordScale(scale, MSDOC_MIN_SCALE, MSDOC_MAX_SCALE)
  }

  let ready = false
  const applyResponsiveLayout = () => {
    const restorePosition = ready && binary ? captureDocPosition(target, pages) : undefined
    if (view && fittedImages) {
      for (const page of pages) fitInlineDocImages(page, view, fittedImages)
    }
    if (!ready) {
      if (measure) {
        if (!pages[0].firstElementChild?.getClientRects().length) return
        pages = paginateDoc(pages)
      }
      if (view) addRunningStories(pages, rendered, view)
      for (const [index, page] of pages.entries()) {
        page.dataset.pageNumber = String(index + 1)
        page.dataset.viewerAnchorId = 'msdoc-page-' + (index + 1)
        if (page.firstElementChild) observer?.observe(page.firstElementChild)
      }
      ready = true
    }
    let firstScale = currentScale
    let firstFitScale = currentFitScale
    let measured = false

    const availableWidth = Math.max(target.clientWidth - 48, 120)
    // Read all unscaled dimensions before changing transforms or page widths.
    const sizes = pages.map(page => {
      const root = page.firstElementChild as HTMLElement
      const size = authoredPageSize(page)
      return {
        page, root, rootWidth: root.offsetWidth || size.width,
        rootHeight: Math.max(root.scrollHeight, root.offsetHeight, size.height)
      }
    })
    sizes.forEach(({ page, root, rootWidth, rootHeight }) => {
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

    restorePosition?.()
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
  const onImageLoad = (event: Event) => {
    if ((event.target as Element | null)?.localName === 'img') resize()
  }
  if (fitImages) target.addEventListener('load', onImageLoad, true)
  applyResponsiveLayout()
  const stopTracking = binary ? trackDocPages(target, () => ready ? pages : []) : undefined

  return () => {
    stopTracking?.()
    if (fitImages) target.removeEventListener('load', onImageLoad, true)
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
  const paginate = context?.options?.docx?.visualPagination !== false
  const rendered = await parseMsDocToHtml(buffer, {
    // Section metadata is required to select a running story even when the
    // host requests explicit breaks only. The measure flag remains independent.
    parseOptions: { includePageGeometry: true },
    renderOptions: {
      reviewMode: context?.options?.docx?.reviewMode ?? 'all',
      css: defaultMsDocCss(),
      externalLinkPolicy: context?.options?.docx?.externalLinkPolicy ?? 'block',
      externalResourcePolicy: context?.options?.docx?.externalResourcePolicy ?? 'block'
    }
  })

  return mountWordDocument(rendered, target, context, paginate)
}

/** Shared page, zoom, export and cleanup boundary for legacy Word containers. */
export function mountWordDocument(
  rendered: WordDocument, target: HTMLDivElement, context?: FileRenderContext, paginate = false
): AppWrapper {
  const targetWindow = target.ownerDocument.defaultView
  if (!targetWindow) {
    throw new Error('The DOC target must belong to a browser document')
  }
  const style = target.ownerDocument.createElement('style')
  style.dataset.msdoc = ''
  style.textContent = `${rendered.css}\n${WORD_PAGE_CSS}`
  const { stage, measure } = wrapAsWordPages(targetWindow, rendered, paginate)
  target.replaceChildren(style, stage)
  const disposeResponsive = makeMsDocResponsive(
    target, stage, measure, !!rendered.parsed || paginate || !!rendered.layoutPages?.length, !!rendered.parsed, rendered
  )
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
