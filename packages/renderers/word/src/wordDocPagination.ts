import {
  createFileViewerViewStateChange,
  createFileViewerViewStateChangeEmitter,
  registerFileViewerGenericViewStateProvider,
  registerFileViewerViewStateProvider,
  type FileViewerViewState
} from '@file-viewer/core'
import type { MsDocSectionGeometry } from '@file-viewer/doc'

export interface DocSheet {
  width: number
  height: number
  padding: string
}

/** Word measures SEPX dimensions in twips. Partial sections may omit individual margins. */
export function docSheet(fallback: { width: number; height: number }, section?: MsDocSectionGeometry): DocSheet {
  const source = section?.status !== 'invalid' && !section?.budgetExceeded ? section : undefined
  const dimension = (value: number | undefined, initial: number) =>
    value && value >= 1440 && value <= 65535 ? value / 15 : initial
  const width = dimension(source?.pageWidthTwips, fallback.width)
  const height = dimension(source?.pageHeightTwips, fallback.height)
  const { top, right, bottom, left, gutter } = source?.marginsTwips ?? {}
  const inset = (value: number | undefined, extent: number) =>
    value == null || !Number.isFinite(value) ? Math.min(72, extent / 8) : Math.abs(value) / 15
  const vertical = [inset(top, height), inset(bottom, height)]
  const horizontal = [inset(right, width), inset(left, width) + inset(gutter ?? 0, width)]
  // Discard nonsensical margins only on the affected axis, without losing the paper size.
  if (vertical[0] + vertical[1] > height - 48) vertical.fill(inset(undefined, height))
  if (horizontal[0] + horizontal[1] > width - 48) horizontal.fill(inset(undefined, width))
  const padding = [vertical[0], horizontal[0], vertical[1], horizontal[1]]
  return { width, height, padding: padding.map(value => value + 'px').join(' ') }
}

type Piece = { block: HTMLElement; rows?: HTMLTableRowElement[]; cut?: Cut }
type Metrics = {
  block: HTMLElement
  before: number
  after: number
  height: number
  keepNext: boolean
}

/** A boundary is legal only after every vertical merge has ended, including rowspan=0. */
export function rowGroups(rows: HTMLTableRowElement[]) {
  const groups: HTMLTableRowElement[][] = []
  let end = 0
  for (const [index, row] of rows.entries()) {
    if (index >= end) groups.push([])
    groups[groups.length - 1].push(row)
    for (const cell of Array.from(row.cells)) {
      end = Math.max(end, cell.rowSpan === 0 ? rows.length : index + cell.rowSpan)
    }
  }
  return groups
}

const px = (value: string) => Number.parseFloat(value) || 0

interface Cut { node: Text; offset: number; top: number }

/** Break an oversized paragraph at browser line boundaries, never by character count. */
function paragraphCuts(block: HTMLElement, capacity: number, before: number, scale: number) {
  const doc = block.ownerDocument
  const walker = doc.createTreeWalker(block, 4 /* SHOW_TEXT */)
  const range = doc.createRange()
  const cuts: Cut[] = []
  const origin = block.getBoundingClientRect().top
  const line = px(doc.defaultView!.getComputedStyle(block).lineHeight)
  let limit = capacity - before
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const box = (offset: number) => {
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      return range.getBoundingClientRect()
    }
    let low = 0
    while (low < node.length) {
      let high = node.length
      while (low < high) {
        const middle = (low + high) >>> 1
        const rect = box(middle)
        const leading = Math.max(0, line - rect.height / scale) / 2
        if ((rect.bottom - origin) / scale + leading <= limit) low = middle + 1
        else high = middle
      }
      if (low === node.length) break
      const rect = box(low)
      const top = (rect.top - origin) / scale - Math.max(0, line - rect.height / scale) / 2
      if (top <= (cuts[cuts.length - 1]?.top ?? 0) + 1) break
      cuts.push({ node, offset: low, top })
      limit = top + capacity
      low++
    }
  }
  return cuts
}

/** Work from the end so earlier text offsets remain valid. Range preserves nested links and styles. */
function extractTail(block: HTMLElement, cut: Cut) {
  const range = block.ownerDocument.createRange()
  if (cut.offset === 0) {
    // Move a link or styled run intact when its first character starts the new page.
    let start: Node = cut.node
    while (start.parentNode && start.parentNode !== block && !start.previousSibling) start = start.parentNode
    range.setStartBefore(start)
  } else {
    range.setStart(cut.node, cut.offset)
  }
  range.setEnd(block, block.childNodes.length)
  const tail = block.cloneNode(false) as HTMLElement
  tail.style.textIndent = '0'
  tail.style.marginTop = '0'
  tail.append(range.extractContents())
  return tail
}

interface FlowSelectors { paragraph: string; table: string }
const docSelectors: FlowSelectors = { paragraph: 'p.msdoc-paragraph', table: 'table.msdoc-table' }

function planPages(root: HTMLElement, height: number, selectors: FlowSelectors): Piece[][] {
  const view = root.ownerDocument.defaultView!
  const style = view.getComputedStyle(root)
  const capacity = height - px(style.paddingTop) - px(style.paddingBottom)
    - px(style.borderTopWidth) - px(style.borderBottomWidth)
  const scale = root.getBoundingClientRect().width / px(style.width) || 1
  const blocks: Metrics[] = Array.from(root.children, element => {
    const block = element as HTMLElement
    const style = view.getComputedStyle(block)
    return {
      block, before: px(style.marginTop), after: px(style.marginBottom),
      height: block.getBoundingClientRect().height / scale, keepNext: style.breakAfter === 'avoid'
    }
  })
  const pages: Piece[][] = [[]]
  let current = pages[0]
  let used = 0
  let trailing = 0
  const start = () => {
    if (!current.length) return
    current = []
    pages.push(current)
    used = trailing = 0
  }
  for (const [index, item] of blocks.entries()) {
    const { block, before, after, height, keepNext } = item
    const next = blocks[index + 1]
    const withNext = keepNext && next ? Math.max(after, next.before) + next.height : 0
    const gap = Math.max(before, trailing)
    if (withNext && before + height + withNext <= capacity && used + gap + height + withNext > capacity) start()
    if (height > capacity && block.matches(selectors.paragraph)) {
      const cuts = paragraphCuts(block, capacity, before, scale)
      if (cuts.length) {
        start()
        current.push({ block })
        for (const cut of cuts) {
          start()
          current.push({ block, cut })
        }
        used = height - cuts[cuts.length - 1].top
        trailing = after
        continue
      }
    }
    if (height + before > capacity && block.matches(selectors.table)) {
      const table = block as HTMLTableElement
      let piece: Piece | undefined
      for (const rows of rowGroups(Array.from(table.rows))) {
        const groupHeight = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height / scale, 0)
        if (used + (piece ? 0 : Math.max(before, trailing)) + groupHeight > capacity) {
          start()
          piece = undefined
        }
        if (!piece) {
          piece = { block, rows: [] }
          current.push(piece)
          used += Math.max(before, trailing)
        }
        for (const row of rows) piece.rows!.push(row)
        used += groupHeight
      }
      if (piece) {
        trailing = after
        continue
      }
    }
    if (used + Math.max(before, trailing) + height > capacity) start()
    current.push({ block })
    used += Math.max(before, trailing) + height
    trailing = after
  }
  return pages
}

function fragment({ block, rows }: Piece) {
  if (!rows) return block
  const table = block.cloneNode(false) as HTMLTableElement
  for (const column of Array.from(block.children)) {
    if (column.tagName === 'COLGROUP') table.append(column.cloneNode(true))
  }
  const body = table.createTBody()
  for (const row of rows) body.append(row)
  return table
}

/** Measure the unscaled, sanitized flow once. Move existing nodes only after the read phase. */
export function paginateDoc(pages: HTMLElement[], selectors: FlowSelectors = docSelectors) {
  const plans = pages.map(page => {
    const root = page.firstElementChild as HTMLElement
    const height = Number(page.dataset.msdocPageHeight)
    return { page, root, parts: planPages(root, height, selectors) }
  })
  const output: HTMLElement[] = []
  for (const { page, root, parts } of plans) {
    if (parts.length < 2) {
      output.push(page)
      continue
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const first = parts[i][0]
      if (first?.cut) first.block = extractTail(first.block, first.cut)
    }
    const group = page.ownerDocument.createDocumentFragment()
    for (const pieces of parts) {
      const sheet = page.cloneNode(false) as HTMLElement
      const body = root.cloneNode(false) as HTMLElement
      for (const piece of pieces) body.append(fragment(piece))
      sheet.append(body)
      output.push(sheet)
      group.append(sheet)
    }
    page.replaceWith(group)
  }
  return output
}

function pageAt(pages: HTMLElement[], y: number) {
  let low = 0
  let high = pages.length
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (pages[mid].getBoundingClientRect().top <= y) low = mid
    else high = mid
  }
  return low
}

/** Keep the same line near the top when the scaled heights of earlier sheets change. */
export function captureDocPosition(host: HTMLElement, pages: HTMLElement[]) {
  if (!host.scrollTop || !pages.length) return
  const top = host.getBoundingClientRect().top + host.clientTop
  const page = pages[pageAt(pages, top)]
  const before = page.getBoundingClientRect()
  if (!before.height) return
  const fraction = (top - before.top) / before.height
  return () => {
    const after = page.getBoundingClientRect()
    host.scrollTop += after.top - top + after.height * fraction
  }
}

/** Add page navigation to the standard scroll/zoom lifecycle without a second scroll listener. */
export function trackDocPages(host: HTMLElement, getPages: () => HTMLElement[]) {
  const base = registerFileViewerGenericViewStateProvider({ host, renderer: 'office-word-binary', scrollTarget: host })
  const win = host.ownerDocument.defaultView!
  let disposed = false
  let revision = 0
  let pendingPage: number | undefined
  let lastPage: number | undefined
  let titles: readonly string[] = []
  let selected: { index: number; top: number } | undefined
  const state = (value = base.provider.getState()): FileViewerViewState => {
    const pages = getPages()
    if (!pages.length) return { ...value, pageKind: 'page', pageReady: false }
    if (titles.length !== pages.length) titles = Object.freeze(pages.map((_, i) => String(i + 1)))
    // Use the top of the reading area, with a small tolerance for the gap between sheets.
    // The final sheets may share the same scroll position at low zoom.
    const y = host.getBoundingClientRect().top + Math.min(100, host.clientHeight / 4)
    if (selected?.top !== host.scrollTop) selected = undefined
    const atEnd = host.scrollTop > 0 && host.scrollTop + host.clientHeight >= host.scrollHeight - 1
    const index = selected?.index ?? (atEnd ? pages.length - 1 : pageAt(pages, y))
    return { ...value, pageKind: 'page', pageReady: true, pageTitles: titles, page: index + 1, pageCount: pages.length }
  }
  const jump = (page: number) => {
    const pages = getPages()
    if (!pages.length) {
      pendingPage = page
      return
    }
    pendingPage = undefined
    const index = Math.min(pages.length, Math.max(1, Math.trunc(page))) - 1
    const offset = pages[index].getBoundingClientRect().top - host.getBoundingClientRect().top
    host.scrollTop = index === 0 ? 0 : host.scrollTop + offset - host.clientTop
    selected = { index, top: host.scrollTop }
  }
  host.dataset.viewerViewStateProvider = 'doc'
  const events = createFileViewerViewStateChangeEmitter()
  const unsubscribe = base.provider.subscribe!(change => {
    if (pendingPage != null && getPages().length) jump(pendingPage)
    const next = state()
    const crossed = change.action === 'scroll' && next.page !== lastPage && next.page !== undefined
    lastPage = next.page
    events.emit({ ...change, action: crossed ? 'page-change' : change.action, state: next })
  })
  registerFileViewerViewStateProvider(host, {
    getState: state,
    fit: base.provider.fit,
    subscribe(listener) {
      const remove = events.subscribe(listener)
      const frame = win.requestAnimationFrame(() => {
        if (!disposed) listener(createFileViewerViewStateChange(state()))
      })
      return () => { win.cancelAnimationFrame(frame); remove() }
    },
    async applyState(value, options = {}) {
      const previousPage = state().page
      const token = ++revision
      // Old page numbers and absolute offsets no longer apply when switching
      // between automatic and explicit-only pagination. Preserve reading progress.
      const reflow = value.pageCount && value.pageCount !== getPages().length &&
        value.scroll && Number.isFinite(value.scroll.topRatio)
      const restore = reflow ? { ...value, scroll: { ...value.scroll, top: undefined } } : value
      pendingPage = selected = undefined
      await base.provider.applyState!(restore, { ...options, notify: false })
      if (disposed || token !== revision) return state()
      if (!reflow && value.page != null && Number.isFinite(value.page) &&
          (!value.scroll || state().page !== value.page)) jump(value.page)
      const next = state()
      lastPage = next.page
      const changed = next.page !== undefined && next.page !== previousPage
      if (options.notify !== false && (changed || options.action || value.page === undefined || value.scroll)) {
        const change = createFileViewerViewStateChange(next, {
          action: options.action ?? (changed ? 'page-change' : 'restore'), source: options.source ?? 'api'
        })
        events.emit(change)
      }
      return next
    }
  })
  return () => {
    disposed = true
    pendingPage = selected = undefined
    unsubscribe()
    base.destroy()
  }
}
