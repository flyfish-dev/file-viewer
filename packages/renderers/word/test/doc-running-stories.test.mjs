import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { addRunningStories } from '../dist/wordDocRunningStories.js'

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
