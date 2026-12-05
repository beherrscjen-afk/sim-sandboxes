import type { Side } from '../engine'

// One unit ahead of the best quote on this side, still strictly inside the spread.
export function improveQuote(side: Side, bid?: number, ask?: number): number | null {
  if (bid === undefined || ask === undefined || !Number.isSafeInteger(bid) ||
      !Number.isSafeInteger(ask) || bid < 1 || ask - bid < 2) return null
  return side === 'buy' ? bid + 1 : ask - 1
}
