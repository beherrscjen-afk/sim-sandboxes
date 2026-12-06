import assert from 'node:assert/strict'
import test from 'node:test'
import { improveQuote, makerQuoteCenter } from '../src/engine/orderPricing.js'

test('valid nonzero bias moves low-priced quotes by a tick within the 2% cap', () => {
  assert.equal(makerQuoteCenter(160, 1), 161)
  assert.equal(makerQuoteCenter(160, -1), 159)
  assert.equal(makerQuoteCenter(160, 200), 163)
  assert.equal(makerQuoteCenter(160, 201), 160)
  assert.equal(makerQuoteCenter(49, 200), 49)
})

test('inside-spread shortcuts improve the same-side price without crossing', () => {
  assert.equal(improveQuote('buy', 10, 16), 11)
  assert.equal(improveQuote('sell', 10, 16), 15)
  assert.equal(improveQuote('buy', 10, 12), 11)
  assert.equal(improveQuote('sell', 10, 12), 11)
  assert.equal(improveQuote('sell', 999_997, 1_000_000), 999_999)
})

test('inside-spread shortcuts reject an absent, locked, crossed, or invalid book', () => {
  for (const [bid, ask] of [
    [undefined, 20], [10, undefined], [100, 101], [100, 100], [100, 99],
    [0, 2], [.5, 20], [NaN, 20], [1, Infinity],
  ]) {
    assert.equal(improveQuote('buy', bid, ask), null)
    assert.equal(improveQuote('sell', bid, ask), null)
  }
})
