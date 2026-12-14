import assert from 'node:assert/strict'
import test from 'node:test'
import { Function as typstHostFunction } from './browser-host.mjs'

test('the browser bridge only provides the 0.7.0 bootstrap callbacks', () => {
  assert.equal(new typstHostFunction('return 0')(), 0)
  assert.equal(new typstHostFunction('return true')(), true)
  const path = new typstHostFunction('path', 'return path')
  assert.equal(path('/main.typ'), '/main.typ')
  assert.throws(() => new typstHostFunction('m', 'return import(m)')('fs'), /unavailable/)
  for (const args of [
    ['return this'],
    ['path', 'return path', 'return true'],
    ['m', 'return import(m + ".js")'],
    ['return 0;'],
    ['value', 'return value'],
    []
  ]) {
    assert.throws(() => new typstHostFunction(...args), /Unsupported Typst/)
  }
})
