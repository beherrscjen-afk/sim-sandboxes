import type { OrderBook } from './orderBook.js'
import type { PriceBandV1 } from '../protocol/v1.js'

export function depthBandWidth(reference: number) {
  if (reference < 750) return 50
  if (reference < 2_000) return 100
  if (reference < 5_000) return 200
  if (reference < 10_000) return 500
  return 1_000
}

// Half-open intervals in integer prices, exposed as inclusive first and last
// whole prices. Include the official reference even when that band is empty.
export function priceBands(book: OrderBook, width: number, reference: number, owner: string): readonly PriceBandV1[] {
  const bands = new Map<number, PriceBandV1>()
  const bandStart = (price: number) => Math.floor(price / width) * width
  const refStart = bandStart(reference)
  const find = (start: number) => {
    let band = bands.get(start)
    if (!band) {
      band = { fromPrice: Math.max(1, start), toPrice: start + width - 1,
        totalQty: 0, playerQty: 0, bidQty: 0, askQty: 0, containsOfficialPrice: start === refStart }
      bands.set(start, band)
    }
    return band
  }
  find(refStart)
  for (const side of ['buy', 'sell'] as const) {
    for (const order of book.quotes(side)) {
      const band = find(bandStart(order.price))
      band.totalQty += order.qty
      if (order.owner === owner) band.playerQty += order.qty
      if (side === 'buy') band.bidQty += order.qty
      else band.askQty += order.qty
    }
  }
  return Object.freeze([...bands.entries()].sort(([a], [b]) => a - b).map(([, band]) => Object.freeze(band)))
}
