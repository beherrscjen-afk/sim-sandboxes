import { commodityIds } from '../game/catalog.js'
import { supplyStrategies, eventIds, barterIds } from '../game/rules.js'
import { PRICE_CAP, QTY_CAP } from '../engine/ledger.js'
import type { ActionV1 } from './v1.js'

export function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export const integer = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

function member<T>(values: readonly T[], value: unknown): value is T {
  return values.some(item => item === value)
}

export const keys = (v: Record<string, unknown>, allowed: readonly string[]) =>
  Reflect.ownKeys(v).every(key => typeof key === 'string' && allowed.includes(key))

export function normalizeAction(type: unknown, p: unknown): ActionV1 | null {
  if (!record(p)) return null
  const assetId = p.assetId, offerId = p.offerId, instanceId = p.instanceId
  const version = p.expectedRevision
  if (version !== undefined && !integer(version, 0)) return null
  switch (type) {
    case 'BUY_NOW':
    case 'SELL_NOW':
      return keys(p, ['assetId','qty','priceLimit']) && member(commodityIds, assetId) && integer(p.qty, 1, QTY_CAP) &&
        (p.priceLimit === undefined || integer(p.priceLimit, 1, PRICE_CAP))
        ? { type, payload: { assetId, qty: p.qty, priceLimit: p.priceLimit } } : null
    case 'LIST_ITEMS': {
      const ids = p.instanceIds
      if (!keys(p, ['assetId','qty','price','instanceIds','maxFee','minNet','referenceRevision']) || !member(commodityIds, assetId) || !integer(p.qty, 1, 10) ||
          (p.maxFee !== undefined && !integer(p.maxFee, 0)) || (p.referenceRevision !== undefined && !integer(p.referenceRevision, 0)) ||
          (p.minNet !== undefined && !integer(p.minNet, 0)) ||
          !integer(p.price, 1, PRICE_CAP) || (ids !== undefined &&
            (!Array.isArray(ids) || ids.length !== p.qty || !Array.from(ids).every(id => integer(id, 1)) || new Set(ids).size !== ids.length))) return null
      return { type, payload: { assetId, qty: p.qty, price: p.price, instanceIds: ids && [...ids],
        maxFee: p.maxFee, minNet: p.minNet, referenceRevision: p.referenceRevision } }
    }
    case 'CANCEL_LISTING':
      return keys(p, ['assetId','orderId']) && member(commodityIds, assetId) && integer(p.orderId, 1)
        ? { type, payload: { assetId, orderId: p.orderId } } : null
    case 'BARTER':
      return keys(p, ['offerId','offerRevision']) && member(barterIds, offerId) && (p.offerRevision === undefined || integer(p.offerRevision, 0))
        ? { type, payload: { offerId, offerRevision: p.offerRevision } } : null
    case 'MOVE_ITEM':
      return keys(p, ['instanceId','zone','x','y','rotated','expectedRevision']) && integer(instanceId, 1) &&
        (p.zone === 'warehouse' || p.zone === 'backpack') && integer(p.x, 0, 20) && integer(p.y, 0, 20) &&
        (p.rotated === undefined || typeof p.rotated === 'boolean')
        ? { type, payload: { instanceId, zone: p.zone, x: p.x, y: p.y, rotated: p.rotated, expectedRevision: version } } : null
    case 'ROTATE_ITEM':
      return keys(p, ['instanceId','expectedRevision']) && integer(instanceId, 1)
        ? { type, payload: { instanceId, expectedRevision: version } } : null
    case 'SET_SUPPLY_STRATEGY':
      return keys(p, ['strategy']) && member(supplyStrategies, p.strategy) ? { type, payload: { strategy: p.strategy } } : null
    case 'SET_REST':
      return keys(p, ['resting']) && typeof p.resting === 'boolean' ? { type, payload: { resting: p.resting } } : null
    case 'TRIGGER_EVENT':
      return keys(p, ['event','assetId']) && member(eventIds, p.event) && (assetId === undefined || member(commodityIds, assetId))
        ? { type, payload: { event: p.event, assetId } } : null
    case 'SET_TAX':
      return keys(p, ['bps']) && integer(p.bps, 0, 800) ? { type, payload: { bps: p.bps } } : null
    case 'REFRESH_CONTACT':
      return keys(p, ['offerId']) && member(barterIds, offerId) ? { type, payload: { offerId } } : null
    case 'SET_SPEED':
      return keys(p, ['speed']) && (p.speed === 0.5 || p.speed === 1 || p.speed === 1.5 || p.speed === 2 || p.speed === 5)
        ? { type, payload: { speed: p.speed } } : null
    case 'AUTO_ORGANIZE_WAREHOUSE': case 'PAUSE': case 'RESUME': case 'STEP':
      return keys(p, []) ? { type, payload: {} } : null
    default: return null
  }
}
