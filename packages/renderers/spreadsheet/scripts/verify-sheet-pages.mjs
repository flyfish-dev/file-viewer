import assert from 'node:assert/strict'
import { createSpreadsheetRangeNavigation } from '../dist/spreadsheet/rangeNavigation.js'

const ids = [0, 2, 4], names = ['One', 'Three', 'Five']
let active = ids[0]
const navigation = createSpreadsheetRangeNavigation({
  ready: Promise.resolve(),
  isVisibleSheet: id => ids.includes(id),
  getScale: () => 1,
  resolvePage: page => ids[page - 1],
  getState: () => ({
    page: ids.indexOf(active) + 1, pageCount: 3, pageTitles: names,
    pageKind: 'sheet', pageReady: true, spreadsheet: {sheetId: active}
  }),
  restoreState: state => { if (state.spreadsheet?.sheetId !== undefined) active = state.spreadsheet.sheetId },
  clearJump() {}, jump() {}
})
const api = navigation.provider, changes = []
api.subscribe(change => changes.push([change.action, change.state.page, change.source]))
assert.equal((await api.applyState({page: 2})).spreadsheet.sheetId, 2)
assert.deepEqual(changes, [['page-change', 2, 'api']])
await api.applyState({page: 3}, {notify:false})
assert.equal(api.getState().spreadsheet.sheetId, 4)
assert.equal(changes.length, 1)
await api.applyState({page: 99})
assert.equal(changes.filter(change => change[0] === 'page-change').length, 1)
assert.equal((await api.applyState({page: -1})).spreadsheet.sheetId, 0)
assert.equal((await api.applyState({page: 2.8})).spreadsheet.sheetId, 2)
assert.equal((await api.applyState({page: NaN})).spreadsheet.sheetId, 2)
assert.equal((await api.applyState({spreadsheet:{sheetId: 1}})).spreadsheet.status, 'rejected')
console.log('Stable visible sheet ordinals, clamping, fractional/invalid pages, hidden IDs, quiet and duplicate transitions passed.')
