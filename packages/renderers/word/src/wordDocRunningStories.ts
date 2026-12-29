import { formatCssPixels } from '@file-viewer/core'
import { sanitizeMsDocHtml, type MsDocParseResult } from '@file-viewer/doc'

interface DocRunningSource {
  headerFooterHtml?: string[]
  parsed?: Pick<MsDocParseResult, 'pageSections' | 'headerFooters'>
}

/** Bind running content only after body pagination; it must never create body pages. */
export function addRunningStories(pages: HTMLElement[], rendered: DocRunningSource, win: Window) {
  const running = rendered.parsed?.headerFooters
  const html = rendered.headerFooterHtml
  if (!running || !html) return
  const geometry = new Map(rendered.parsed?.pageSections?.map(row => [row.headerFooterIndex, row.section]))
  const templates = new Map<number, DocumentFragment>()
  const seen = new Set<number>()
  let logicalPage = 0
  for (const sheet of pages) {
    logicalPage++
    const body = sheet.firstElementChild as HTMLElement
    // A continuous section may start mid-sheet. The first body block, including
    // a continuation after an automatic split, identifies the section of this sheet.
    const sectionKey = (body.firstElementChild as HTMLElement | null)?.dataset.msdocSection ?? sheet.dataset.msdocSection
    if (sectionKey == null) continue
    const section = Number(sectionKey), options = geometry.get(section)
    const slots = running.sections[section]
    if (!slots || !options || options.status === 'invalid' || options.budgetExceeded) continue
    const entersSection = !seen.has(section)
    // Word decides recto/verso from the actual page label, not a DOM index.
    // When restart is off the stored start operand is ignored (MS-DOC 2.6.4).
    if (entersSection && options.restartPageNumbering) logicalPage = options.pageNumberStart ?? 0
    const first = entersSection && options.differentFirstPage
    seen.add(section)
    const even = logicalPage % 2 === 0 && running.evenAndOdd
    const ids = [first ? slots.firstHeader : even ? slots.evenHeader : slots.oddHeader,
      first ? slots.firstFooter : even ? slots.evenFooter : slots.oddFooter]
    // The exact textbox renderer has zero padding on its outer shell and places
    // the paper's real margins on an inner body. Ordinary flow uses its own padding.
    const marginBox = body.querySelector<HTMLElement>(':scope > .msdoc-layout-page > .msdoc-layout-body') ?? body
    const padding = win.getComputedStyle(marginBox)
    for (const [side, id] of ids.entries()) {
      if (id == null || !html[id]) continue
      let fragment = templates.get(id)
      if (!fragment) {
        fragment = sanitizeMsDocHtml(html[id], win)
        templates.set(id, fragment)
      }
      const el = body.ownerDocument.createElement(side === 0 ? 'header' : 'footer')
      el.className = 'msdoc-running-story'
      el.style.left = padding.paddingLeft
      el.style.right = padding.paddingRight
      // Word's omitted-distance default depends on the installation locale.
      // Without that context use this viewer's half-inch fallback, not an inferred file value.
      const distance = (side === 0 ? options.headerDistanceTwips : options.footerDistanceTwips) ?? 720
      el.style[side === 0 ? 'top' : 'bottom'] = formatCssPixels(distance / 15)
      el.append(fragment.cloneNode(true))
      if (side === 0) {
        body.prepend(el)
      } else {
        // Preserve the body's last-paragraph margin when the footer becomes the
        // DOM's final child. Reading, search and export order remains header/body/footer.
        const last = body.lastElementChild as HTMLElement | null
        if (last && body.hasAttribute('data-msdoc-flow') && !last.matches('header.msdoc-running-story'))
          last.dataset.msdocFlowEnd = ''
        body.append(el)
      }
    }
  }
}
