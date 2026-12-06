import type { SnapshotV1, ActionV1 } from '../protocol/v1.js'
import { commodityIds } from '../game/catalog.js'

type MockAction = Extract<ActionV1, { type: 'BUY_NOW' | 'SELL_NOW' | 'LIST_ITEMS' | 'SET_REST' }>
export const mockDecisionInterval = 24

export function mockPolicy(snapshot: SnapshotV1): MockAction | null {
  const ai = snapshot.ai
  if (!ai) return null
  const held = ai.stock
  const ready = held.field_medkit && held.weapon_parts && held.circuit_board && (held.ap_ammo_box || held.ballistic_vest)
  const rest = !ready && ai.cash < 8_000
  if (ai.nextResting !== rest) return { type: 'SET_REST', payload: { resting: rest } }
  for (const assetId of commodityIds) {
    const { bids, asks, officialPrice: price, minListingPrice, maxListingPrice } = snapshot.markets[assetId]
    const bid = bids[0]?.price, ask = asks[0]?.price
    const retain = assetId === 'weapon_parts' ? 3 :
      assetId === 'ap_ammo_box' || assetId === 'ballistic_vest' || assetId === 'field_medkit' || assetId === 'circuit_board' ? 1 : 0
    if (ai.sellable[assetId] > retain && bid !== undefined && 100 * bid >= 97 * price)
      return { type: 'SELL_NOW', payload: { assetId, qty: 1, priceLimit: bid } }
    if (ai.sellable[assetId] > retain + 1 && ai.orders.length < 3 && !ai.orders.some(order => order.assetId === assetId))
      return { type: 'LIST_ITEMS', payload: { assetId, qty: 1, price: Math.min(maxListingPrice, Math.max(minListingPrice, ask ?? price)) } }
    if (ai.stock[assetId] < retain && ask !== undefined && ai.cash > ask * 2 && 100 * ask <= 100 * price)
      return { type: 'BUY_NOW', payload: { assetId, qty: 1, priceLimit: ask } }
  }
  return null
}
