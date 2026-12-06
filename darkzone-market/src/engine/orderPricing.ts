import type { Side } from './types.js'

// One unit ahead of the best quote on this side, still strictly inside the spread.
export function improveQuote(side: Side, bid?: number, ask?: number): number | null {
  if (bid === undefined || ask === undefined || !Number.isSafeInteger(bid) ||
      !Number.isSafeInteger(ask) || bid < 1 || ask - bid < 2) return null
  return side === 'buy' ? bid + 1 : ask - 1
}

export const MAX_QUOTE_BIAS_BPS = 200

// Ensure a nonzero valid signal moves at least one tick when the 2% ceiling permits it.
// Below 50 units, even one tick would exceed the ceiling, so keep the original quote.
export function makerQuoteCenter(center: number, biasBps: number): number {
  if (!Number.isSafeInteger(biasBps) || !biasBps || Math.abs(biasBps) > MAX_QUOTE_BIAS_BPS) return center
  const maxTicks = Math.floor(center * MAX_QUOTE_BIAS_BPS / 10_000)
  const ticks = Math.max(1, Math.round(center * Math.abs(biasBps) / 10_000))
  return center + Math.sign(biasBps) * Math.min(maxTicks, ticks)
}
