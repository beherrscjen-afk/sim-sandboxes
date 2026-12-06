import { PRICE_CAP, fee } from '../engine/ledger.js'
import { catalog } from './catalog.js'

export const referenceInterval = 20
const sampleAge = 60
type Sample = { tick: number; price: number; qty: number; buyer: string; seller: string }

const ceilDiv = (v: number, by: number) => Math.floor((v + by - 1) / by)
export function listingQuote(reference: number, original: number, qty: number, price: number, taxBps: number, heavyTax: boolean) {
  const minListingPrice = Math.max(ceilDiv(40 * reference, 100), ceilDiv(original, 4))
  const maxListingPrice = Math.min(5 * reference, 10 * original, PRICE_CAP)
  // Prices and thresholds are represented in quarters for the 1.25R boundary.
  const p = 4 * price
  const feeUnits = p * (heavyTax ? 150 : 50) +
    Math.max(0, Math.min(p, 8 * reference) - 5 * reference) * 200 +
    Math.max(0, Math.min(p, 12 * reference) - 8 * reference) * 500 +
    Math.max(0, p - 12 * reference) * 1000
  const listingFee = Math.max(1, ceilDiv(qty * feeUnits, 40_000))
  const tax = qty * fee(price, taxBps)
  return { fee: listingFee, tax, net: qty * price - tax - listingFee, minListingPrice, maxListingPrice,
    withinLimits: price >= minListingPrice && price <= maxListingPrice }
}

export class OfficialPrices {
  readonly prices = catalog.map(item => item.referencePrice)
  readonly revisions = catalog.map(() => 0)
  private readonly history = catalog.map(() => [] as Sample[])

  trade(asset: number, sample: Sample) {
    const samples = this.history[asset]
    samples.push(sample)
    if (samples.length > 4096) samples.shift()
  }

  update(tick: number) {
    for (const [asset, samples] of this.history.entries()) {
      let old = 0
      while (old < samples.length && samples[old].tick <= tick - sampleAge) old++
      if (old) samples.splice(0, old)
      if (samples.length < 5) continue
      const pairs = new Map<string, number>(), buyers = new Map<string, number>(), sellers = new Map<string, number>()
      const participants = new Set<string>()
      const weighted: { price: number; qty: number }[] = []
      let total = 0
      for (const s of samples) {
        const k = s.buyer < s.seller ? s.buyer + ':' + s.seller : s.seller + ':' + s.buyer
        const pairQty = pairs.get(k) ?? 0, buyQty = buyers.get(s.buyer) ?? 0, sellQty = sellers.get(s.seller) ?? 0
        const qty = Math.min(s.qty, 3 - pairQty, 5 - buyQty, 5 - sellQty)
        if (!qty) continue
        pairs.set(k, pairQty + qty)
        buyers.set(s.buyer, buyQty + qty)
        sellers.set(s.seller, sellQty + qty)
        participants.add(s.buyer).add(s.seller)
        total += qty
        weighted.push({ price: s.price, qty })
      }
      if (total < 10 || weighted.length < 5 || participants.size < 4 || buyers.size < 2 || sellers.size < 2) continue
      weighted.sort((a, b) => a.price - b.price)
      let seen = 0
      const median = weighted.find(s => (seen += s.qty) * 2 >= total)!.price
      const current = this.prices[asset], original = catalog[asset].referencePrice
      const delta = Math.trunc((median - current) / 4)
      const cap = Math.floor(current * 12 / 100)
      const next = Math.max(Math.ceil(original / 2), Math.min(Math.floor(original * 5 / 2), current + Math.max(-cap, Math.min(cap, delta))))
      if (next !== current) {
        this.prices[asset] = next
        this.revisions[asset]++
      }
    }
  }

  state() { return [this.prices, this.revisions, this.history] }
}
