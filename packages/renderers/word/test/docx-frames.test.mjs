import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { observeDocxFrames } from '../dist/docxFrames.js'

for (const [name, color] of [['light', 'white'], ['dark', '#1e1e1e'], ['authored', '#d9ead3']]) {
  for (const paged of [false, true]) {
    test(`keeps ${name} paper paint across ${paged ? 'paged' : 'flow'} zoom frames`, () => {
      const dom = new JSDOM(`<style>.docx-wrapper > section.docx { background: ${color} }</style>
        <main><div class="docx-wrapper"><section class="docx">Page</section></div></main>`)
      try {
        const target = dom.window.document.querySelector('main')
        const page = target.querySelector('section.docx')
        const before = dom.window.getComputedStyle(page).backgroundColor
        const snapshots = []
        const dispose = observeDocxFrames(target, paged, frames => snapshots.push(frames))
        assert.equal(snapshots.length, 1)
        const [frame] = snapshots[0]
        assert.equal(frame.className, paged ? 'docx-page-frame' : 'docx-flow-frame')
        assert.equal(frame.style.getPropertyValue('--file-viewer-docx-page-background'), before)
        assert.equal(frame.firstElementChild, page)
        assert.equal(page.style.backgroundColor, '', 'Keep authored inline styles and print rules authoritative')
        dispose()
      } finally { dom.window.close() }
    })
  }
}

test('waits for pagination ownership before reading and wrapping paper', async () => {
  const dom = new JSDOM('<main><div class="docx-wrapper" data-docx-paginating="true"><section class="docx">Page</section></div></main>')
  try {
    const target = dom.window.document.querySelector('main')
    const wrapper = target.firstElementChild
    const page = wrapper.firstElementChild
    let frames = []
    const dispose = observeDocxFrames(target, true, next => { frames = next })
    assert.equal(page.parentElement, wrapper)
    assert.equal(frames.length, 0)
    page.style.backgroundColor = '#fff2cc'
    wrapper.dataset.docxPaginating = 'false'
    await new Promise(resolve => dom.window.setTimeout(resolve, 0))
    assert.equal(frames.length, 1)
    assert.equal(frames[0].style.getPropertyValue('--file-viewer-docx-page-background'), 'rgb(255, 242, 204)')
    assert.equal(page.style.backgroundColor, 'rgb(255, 242, 204)')
    dispose()
  } finally { dom.window.close() }
})

test('new engine waits during resource loading before pagination is scheduled', async () => {
    const dom = new JSDOM('<main><div class="docx-wrapper" data-docx-page-layout="paged"><section class="docx">Page</section></div></main>')
    try {
      const target = dom.window.document.querySelector('main')
      const wrapper = target.firstElementChild
      const page = wrapper.firstElementChild
      let frames = []
      const dispose = observeDocxFrames(target, true, next => { frames = next })
      assert.equal(page.parentElement, wrapper)
      assert.equal(frames.length, 0)
      wrapper.dataset.docxPaginationScheduled = 'true'
      await new Promise(resolve => dom.window.setTimeout(resolve, 0))
      assert.equal(frames.length, 0)
      wrapper.dataset.docxPaginationScheduled = 'false'
      wrapper.dataset.docxPaginated = 'true'
      await new Promise(resolve => dom.window.setTimeout(resolve, 0))
      assert.equal(frames.length, 1)
      assert.equal(frames[0].firstElementChild, page)
      dispose()
    } finally { dom.window.close() }
})

test('failed or disposed layout never silently races measured ownership', async () => {
    for (const cancelled of [false, true]) {
      const dom = new JSDOM('<main><div class="docx-wrapper" data-docx-page-layout="paged"><section class="docx">Page</section></div></main>')
      try {
        const target = dom.window.document.querySelector('main')
        const wrapper = target.firstElementChild
        let frames = []
        const dispose = observeDocxFrames(target, true, next => { frames = next })
        if (cancelled) dispose()
        wrapper.dataset.docxLayoutError = 'layout failed'
        await new Promise(resolve => dom.window.setTimeout(resolve, 0))
        assert.equal(frames.length, cancelled ? 0 : 1)
        dispose()
      } finally { dom.window.close() }
    }
})


for (const [layout, settled] of [['legacy', false], ['flow', false], ['paged', true]]) {
  test(`frames an owned detached ${layout} target before mounting`, () => {
    const dom = new JSDOM('<body></body>')
    try {
      const target = dom.window.document.createElement('main')
      target.innerHTML = '<div class="docx-wrapper"><section class="docx">Page</section></div>'
      const wrapper = target.firstElementChild
      if (layout !== 'legacy') wrapper.dataset.docxPageLayout = layout
      if (settled) wrapper.dataset.docxPaginated = 'true'
      const page = wrapper.firstElementChild
      const snapshots = []
      const dispose = observeDocxFrames(target, layout === 'paged', frames => snapshots.push(frames))
      assert.equal(snapshots.length, 1)
      assert.equal(snapshots[0][0].firstElementChild, page)
      dom.window.document.body.appendChild(target)
      assert.equal(target.querySelectorAll('[data-docx-responsive-frame]').length, 1)
      dispose()
    } finally { dom.window.close() }
  })
}

test('a pending detached wrapper must not acquire frames after replacement', async () => {
  const dom = new JSDOM('<main><div class="docx-wrapper" data-docx-page-layout="paged"><section class="docx">Old page</section></div></main>')
  try {
    const target = dom.window.document.querySelector('main')
    const oldWrapper = target.firstElementChild
    const oldPage = oldWrapper.firstElementChild
    const snapshots = []
    const dispose = observeDocxFrames(target, true, frames => snapshots.push(frames))
    assert.equal(oldPage.parentElement, oldWrapper)
    target.replaceChildren()
    dom.window.document.body.appendChild(oldWrapper)
    oldWrapper.dataset.docxPaginated = 'true'
    await new Promise(resolve => dom.window.setTimeout(resolve, 0))
    assert.equal(snapshots.length, 0)
    assert.equal(oldPage.parentElement, oldWrapper)
    dispose()
  } finally { dom.window.close() }
})
