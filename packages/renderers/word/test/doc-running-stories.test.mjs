import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { addRunningStories } from '../dist/wordDocRunningStories.js'
import renderDoc, { mountWordDocument } from '../dist/wordDoc.js'
import { runningStoryDoc } from '../../doc/test/helpers/header-footer-fixture.mjs'

test('running stories are placed on settled physical pages without changing their body content', () => {
  const dom = new JSDOM('<!doctype html><main></main>')
  const d = dom.window.document
  // A second sheet in section zero simulates an automatic overflow split;
  // the two other section starts exercise ordinary inheritance and clearing.
  const pages = [0, 0, 1, 2].map((section, i) => {
    const page = d.createElement('section')
    const body = d.createElement('div')
    body.style.padding = '32px 27px 36px 22px'
    body.dataset.msdocFlow = ''
    const p = d.createElement('p')
    p.dataset.msdocSection = String(section)
    p.textContent = 'Body ' + i
    body.append(p); page.append(body); d.body.append(page)
    return page
  })
  const empty = '<p></p>', odd = '<p>Odd header</p>', even = '<p>Even header</p>', footer = '<p>Footer</p>'
  const slots = { oddHeader: 1, evenHeader: 2, firstHeader: 0, oddFooter: 3, evenFooter: 3, firstFooter: 0 }
  const parsed = { headerFooters:{ evenAndOdd:true, sections:[slots, slots, {...slots,evenFooter:0}] },
    pageSections:[0,1,2].map(i=>({ headerFooterIndex:i, section:{ differentFirstPage:i===0, footerDistanceTwips:360, headerDistanceTwips:600 } })) }
  addRunningStories(pages, { parsed, headerFooterHtml:[empty,odd,even,footer] }, dom.window)
  assert.deepEqual(pages.map(p=>p.querySelector('header').textContent), ['', 'Even header', 'Odd header', 'Even header'])
  assert.deepEqual(pages.map(p=>p.querySelector('footer').textContent), ['', 'Footer', 'Footer', ''])
  assert.deepEqual(pages.map(p=>p.querySelector('div > p').textContent), ['Body 0','Body 1','Body 2','Body 3'])
  assert.deepEqual([...pages[1].firstElementChild.children].map(el=>el.tagName), ['HEADER','P','FOOTER'])
  assert.equal(pages[1].querySelector('p[data-msdoc-flow-end]').textContent,'Body 1')
  assert.equal(pages[1].querySelector('footer').style.bottom, '24px')
  assert.equal(pages[1].querySelector('header').style.top, '40px')
  assert.equal(pages[1].querySelector('header').style.left, '22px')
  assert.equal(pages[1].querySelector('footer').style.right, '27px')
  dom.window.close()
})

test('Word uses section page labels for odd/even stories, including restart at 1 or 2', () => {
  const dom = new JSDOM('<main></main>')
  const d = dom.window.document
  const slots = { oddHeader:0, evenHeader:1, oddFooter:0, evenFooter:1 }
  const starts = [{restartPageNumbering:true,pageNumberStart:2},{restartPageNumbering:true,pageNumberStart:1},
    {restartPageNumbering:true,pageNumberStart:2},{restartPageNumbering:false,pageNumberStart:8}]
  const pages = [0,0,1,2,2,3].map(i=>{
    const page = d.createElement('section');page.dataset.msdocSection = String(i)
    page.append(d.createElement('div'));d.body.append(page);return page
  })
  const parsed = {headerFooters:{evenAndOdd:true,sections:starts.map(()=>slots)},
    pageSections:starts.map((section,i)=>({headerFooterIndex:i,section}))}
  addRunningStories(pages,{parsed,headerFooterHtml:['<p>Odd</p>','<p>Even</p>']},dom.window)
  assert.deepEqual(pages.map(p=>p.querySelector('header').textContent), ['Even','Odd','Odd','Even','Odd','Even'])
  assert.deepEqual(pages.map(p=>p.querySelector('footer').textContent), ['Even','Odd','Odd','Even','Odd','Even'])
  dom.window.close()
})

test('an exact-layout textbox page uses the inner body margins, not the zero-padding shell', () => {
  const dom = new JSDOM('<section data-msdoc-section="0"><div style="padding:0"><section class="msdoc-layout-page"><div class="msdoc-layout-body" style="padding:10px 71px 22px 43px"><p>Authored body</p></div></section></div></section>')
  const sheet = dom.window.document.querySelector('[data-msdoc-section]')
  const inner = sheet.querySelector('.msdoc-layout-body'), before = inner.outerHTML
  const parsed = {headerFooters:{evenAndOdd:false,sections:[{oddHeader:0,oddFooter:1}]},
    pageSections:[{headerFooterIndex:0,section:{headerDistanceTwips:567,footerDistanceTwips:708}}]}
  addRunningStories([sheet],{parsed,headerFooterHtml:['<p>Header</p>','<p>Footer</p>']},dom.window)
  for (const el of sheet.querySelectorAll('header,footer')) {
    assert.equal(el.style.left,'43px');assert.equal(el.style.right,'71px')
  }
  assert.equal(sheet.querySelector('header').style.top,'37.8px')
  assert.equal(sheet.querySelector('footer').style.bottom,'47.2px')
  assert.equal(inner.outerHTML,before)
  dom.window.close()
})


test('binary DOC retains section running stories in explicit-break mode', async () => {
  for (const evenAndOdd of [true, false]) {
    const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
    const target = dom.window.document.querySelector('div')
    const bytes = runningStoryDoc({ evenAndOdd })
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const instance = await renderDoc(buffer, target, { options: { docx: { visualPagination: false } } })
    try {
      const pages = [...target.querySelectorAll('.msdoc-stage > .msdoc-page')]
      assert.deepEqual(pages.map(p => p.dataset.msdocSection), ['0', '1', '2'])
      assert.deepEqual(pages.map(p => p.querySelector('header')?.textContent.trim()),
        ['', evenAndOdd ? 'Even header' : 'Regular header', 'Regular header'])
      assert.deepEqual(pages.map(p => p.querySelector('footer')?.textContent.trim()),
        ['', evenAndOdd ? 'Even footer' : 'Regular footer', ''])
      assert.deepEqual(pages.map(p => p.querySelector(':scope > .msdoc-root > p.msdoc-paragraph:not(.msdoc-running-story)')?.textContent.trim()),
        ['Body one', 'Body two', 'Body three'])
      assert.equal(pages.length, 3)
    } finally {
      instance.unmount()
      assert.equal(target.children.length, 0)
      dom.window.close()
    }
  }
})

test('explicit-break mode does not measure or split a continuous geometry change', () => {
  const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
  const target = dom.window.document.querySelector('div')
  const section = { status: 'explicit', pageWidthTwips: 12000, pageHeightTwips: 9000, breakKind: 2,
    marginsTwips: { top: 750, bottom: 750, left: 750, right: 750 } }
  const parsed = {
    blocks: [{}, {}, {}],
    pageSections: [
      { blockIndex: 0, headerFooterIndex: 0, section: { ...section, differentFirstPage: true } },
      { blockIndex: 1, headerFooterIndex: 1, section: { ...section, pageWidthTwips: 9000, breakKind: 0 } },
    ],
    headerFooters: { evenAndOdd: false, sections: [
      { firstHeader: 0, oddHeader: 1, oddFooter: 2 },
      { oddHeader: 1, oddFooter: 2 },
    ] },
  }
  const html = '<p class="msdoc-paragraph" style="height:2000px">Long body</p>' +
    '<p class="msdoc-paragraph">Continuous section</p>' +
    '<p class="msdoc-paragraph" style="break-before:page">Explicit page</p>'
  const instance = mountWordDocument({ html, css: '', parsed, headerFooterHtml: ['<p></p>', '<p>Running header</p>', '<p>Running footer</p>'] }, target)
  try {
    const pages = [...target.querySelectorAll('.msdoc-stage > .msdoc-page')]
    assert.equal(pages.length, 2)
    assert.deepEqual(pages.map(p => p.dataset.msdocPageWidth), ['800', '600'])
    assert.deepEqual(pages.map(p => p.querySelector('header')?.textContent.trim()), ['', 'Running header'])
    assert.deepEqual(pages.map(p => p.querySelector('footer')?.textContent.trim()), [undefined, 'Running footer'])
    assert.match(pages[0].textContent, /Long bodyContinuous section/)
    assert.match(pages[1].textContent, /Explicit page/)
  } finally { instance.unmount(); dom.window.close() }
})

test('unmapped running stories are not guessed when section metadata is absent', () => {
  const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
  const target = dom.window.document.querySelector('div')
  const instance = mountWordDocument({ html: '<p class="msdoc-paragraph">Body</p>', css: '',
    parsed: { blocks: [{}], headerFooters: { sections: [{ oddHeader: 0 }] } },
    headerFooterHtml: ['<p>Unmapped header</p>'] }, target)
  try {
    assert.equal(target.querySelectorAll('.msdoc-page').length, 1)
    assert.equal(target.querySelector('header'), null)
    assert.equal(target.querySelector('.msdoc-page').textContent, 'Body')
  } finally { instance.unmount(); dom.window.close() }
})


// The parser's section status and Bkc operand are independent. A valid
// partial SEPX can prove a page break; an invalid or exhausted one cannot.
test('explicit-break mode uses only proven page-kind section boundaries', () => {
  const section = { status: 'explicit', pageWidthTwips: 12000, pageHeightTwips: 9000,
    marginsTwips: { top: 750, bottom: 750, left: 750, right: 750 }, breakKind: 2 }
  const cases = [
    ['continuous', { breakKind: 0 }, false, true],
    ['new column', { breakKind: 1 }, false, true],
    ['next page', { breakKind: 2 }, true, true],
    ['even page', { breakKind: 3 }, true, true],
    ['odd page', { breakKind: 4 }, true, true],
    ['partial with proven break', { status: 'partial', breakKind: 2 }, true, true],
    ['partial, omitted operand', { status: 'partial', breakKind: undefined }, false, true],
    ['reserved operand', { breakKind: 255 }, false, true],
    ['invalid, omitted operand', { status: 'invalid', breakKind: undefined }, false, false],
    ['invalid with parsed prefix', { status: 'invalid', breakKind: 2 }, false, false],
    ...['scannedBytes', 'sprms', 'unknownSprms'].map(budgetExceeded =>
      ['exhausted ' + budgetExceeded, { status: 'partial', budgetExceeded, breakKind: 2 }, false, false]),
  ]
  for (const [name, overrides, startsPage, trustedStories] of cases) {
    // An actual paragraph page break is independent of the section's Bkc. It
    // keeps the known section identity but cannot render a corrupt running story.
    for (const manual of [false, true]) {
      const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
      const target = dom.window.document.querySelector('div')
      const parsed = {
        blocks: Array.from({ length: manual ? 3 : 2 }, () => ({})),
        pageSections: [
          { blockIndex: 0, headerFooterIndex: 0, section },
          { blockIndex: 1, headerFooterIndex: 1, section: { ...section, pageWidthTwips: 9000, ...overrides } },
        ],
        headerFooters: { evenAndOdd: false, sections: [{ oddHeader: 0 }, { oddHeader: 1 }] },
      }
      const html = '<p class="msdoc-paragraph">First body</p><p class="msdoc-paragraph">Second body</p>' +
        (manual ? '<p class="msdoc-paragraph" style="break-before:page">Actual page break</p>' : '')
      const instance = mountWordDocument({ html, css: '', parsed,
        headerFooterHtml: ['<p>First header</p>', '<p>Second header</p>'] }, target)
      try {
        const pages = [...target.querySelectorAll('.msdoc-stage > .msdoc-page')]
        assert.equal(pages.length, 1 + Number(startsPage) + Number(manual), name)
        assert.deepEqual(pages.flatMap(page =>
          [...page.querySelectorAll(':scope > .msdoc-root > p.msdoc-paragraph')].map(block => block.textContent)),
          manual ? ['First body', 'Second body', 'Actual page break'] : ['First body', 'Second body'], name)
        assert.equal(pages[0].querySelector('header')?.textContent, 'First header', name)
        // Valid partial/continuous/column sections remain usable at a
        // genuine later page boundary; untrusted geometry cannot paint it.
        if (startsPage || manual) {
          const last = pages.at(-1)
          assert.equal(last.dataset.msdocSection, '1', name)
          assert.equal(last.querySelector('header')?.textContent, trustedStories ? 'Second header' : undefined, name)
          if (trustedStories) assert.equal(last.dataset.msdocPageWidth, '600', name)
          else assert.notEqual(last.dataset.msdocPageWidth, '600', name)
        }
      } finally { instance.unmount(); assert.equal(target.children.length, 0); dom.window.close() }
    }
  }
})
