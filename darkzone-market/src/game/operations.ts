import { catalog } from './catalog.js'
import type { NpcState } from './npc.js'
import { keyedSeed, makeRandom, SUPPLY_INTERVAL } from './rules.js'

export const OPERATION_LOCK_LEAD = 4
export const MARKET_PREP_PERCENT = 140
export const EMERGENCY_PREP_PERCENT = 155

const preparationBaskets = [
  [1, 1, 1, 1, 0, 0, 0],
  [1, 1, 1, 0, 1, 0, 0],
  [1, 3, 2, 0, 0, 0, 0],
] as const

export function drawPreparation(seed: number, owner: string, cycle: number): number[] {
  const roll = makeRandom(keyedSeed(seed, 'prep:' + owner, cycle))(100)
  return [...preparationBaskets[roll < 65 ? 0 : roll < 80 ? 1 : 2]]
}

/** Staggers NPCs across six stable groups; interactive accounts join the last group. */
export class OperationCalendar {
  private readonly groups = Array.from({ length: SUPPLY_INTERVAL / 4 }, () => [] as string[])
  private readonly phases = new Map<string, number>()

  constructor(npcIds: readonly string[], includeAI = false) {
    ;[...npcIds].sort().forEach((id, index) => this.add(id, index % this.groups.length))
    this.add('player', this.groups.length - 1)
    if (includeAI) this.add('ai', this.groups.length - 1)
  }

  private add(id: string, group: number) {
    this.groups[group].push(id)
    this.phases.set(id, (group + 1) * 4)
  }

  due(tick: number): readonly string[] {
    if (tick < 4 || tick % 4 !== 0) return []
    return this.groups[(tick / 4 - 1) % this.groups.length]
  }

  locking(tick: number): readonly string[] {
    return this.due(tick + OPERATION_LOCK_LEAD)
  }

  nextTick(id: string, tick: number): number {
    const phase = this.phases.get(id)
    if (phase === undefined) throw new RangeError('Unknown participant')
    return phase + SUPPLY_INTERVAL * (Math.floor((tick - phase) / SUPPLY_INTERVAL) + 1)
  }
}

type ParticipationView = Readonly<{
  stock: readonly number[]
  inventoryUsed: number
  capacity: number
  cash: number
  referencePrices: readonly number[]
  wasCapacityRest: boolean
}>

export function shouldNpcParticipate(npc: NpcState, tick: number, view: ParticipationView) {
  // Consider the known range of preparation loads, without reading the actual draw.
  const options = preparationBaskets.map((basket) => {
    let ownUnits = 0
    let price = 0
    basket.forEach((units, asset) => {
      const owned = Math.min(units, view.stock[asset])
      ownUnits += owned
      price += Math.ceil(view.referencePrices[asset] * EMERGENCY_PREP_PERCENT / 100) * (units - owned)
    })
    return { ownUnits, price }
  })
  const affordable = options.filter(({ price }) => price <= view.cash)
  const normalDropSize = npc.strategy === 'bulk_scavenger' ? 6 : npc.strategy === 'balanced_runner' ? 3 : 2
  const enoughSpaceAfterUse = affordable.some(({ ownUnits }) => view.inventoryUsed - ownUnits + normalDropSize <= view.capacity)
  const threshold = view.wasCapacityRest ? 70 : 85
  const capacityRest = view.inventoryUsed * 100 > threshold * view.capacity && !enoughSpaceAfterUse
  const random = makeRandom(keyedSeed(npc.randomState, 'participation', tick))
  const desire = npc.restPreference ? 25 + random(16) : 93 + random(6)
  return { capacityRest, participates: !capacityRest && affordable.length > 0 && random(100) < desire }
}

type MarkedAsset = { qty: number; expiries: Map<number, number> }

/** Active marks for counted inventories. A consumed lot never increments stock on expiry. */
export class SupplyMarkers {
  private readonly byOwner = new Map<string, (MarkedAsset | undefined)[]>()
  private readonly byExpiry = new Map<number, Set<MarkedAsset>>()

  record(owner: string, asset: number, qty: number, boughtTick: number) {
    const expiry = boughtTick + SUPPLY_INTERVAL
    if (!Number.isSafeInteger(qty) || qty < 1 || !catalog[asset] || !Number.isSafeInteger(expiry) || boughtTick < 0)
      throw new RangeError('Invalid marker lot')
    let assets = this.byOwner.get(owner)
    if (!assets) {
      assets = Array(catalog.length)
      this.byOwner.set(owner, assets)
    }
    const entry = assets[asset] ?? (assets[asset] = { qty: 0, expiries: new Map() })
    if (!Number.isSafeInteger(entry.qty + qty)) throw new RangeError('Marker total exceeds integer limit')
    entry.qty += qty
    entry.expiries.set(expiry, (entry.expiries.get(expiry) ?? 0) + qty)
    let bucket = this.byExpiry.get(expiry)
    if (!bucket) {
      bucket = new Set()
      this.byExpiry.set(expiry, bucket)
    }
    bucket.add(entry)
  }

  expire(tick: number) {
    for (const [expiry, entries] of this.byExpiry) {
      if (expiry > tick) continue
      for (const entry of entries) {
        entry.qty -= entry.expiries.get(expiry) ?? 0
        entry.expiries.delete(expiry)
      }
      this.byExpiry.delete(expiry)
    }
  }

  blocked(owner: string, asset: number) {
    return this.byOwner.get(owner)?.[asset]?.qty ?? 0
  }

  consume(owner: string, asset: number, qty: number) {
    if (!Number.isSafeInteger(qty) || qty < 0) throw new RangeError('Invalid consumed quantity')
    const entry = this.byOwner.get(owner)?.[asset]
    if (!entry || !qty) return 0
    const count = Math.min(qty, entry.qty)
    let remaining = count
    for (const [expiry, amount] of entry.expiries) {
      if (!remaining) break
      const used = Math.min(remaining, amount)
      remaining -= used
      if (amount > used) entry.expiries.set(expiry, amount - used)
      else {
        entry.expiries.delete(expiry)
        const bucket = this.byExpiry.get(expiry)!
        bucket.delete(entry)
        if (!bucket.size) this.byExpiry.delete(expiry)
      }
    }
    entry.qty -= count
    return count
  }

  audit(stockByOwner: (owner: string) => readonly number[]) {
    for (const [owner, entries] of this.byOwner) {
      const stock = stockByOwner(owner)
      for (let asset = 0; asset < entries.length; asset++) {
        const entry = entries[asset]
        if (!entry?.qty) continue
        let total = 0
        for (const [expiry, qty] of entry.expiries) {
          if (!Number.isSafeInteger(qty) || qty <= 0 || !this.byExpiry.get(expiry)?.has(entry))
            throw new Error('Invalid marker expiry entry')
          total += qty
        }
        if (total !== entry.qty || total > stock[asset]) throw new Error('Markers exceed available account stock')
      }
    }
  }

  replayState() {
    const lots: [owner: string, asset: number, expiry: number, qty: number][] = []
    for (const [owner, entries] of this.byOwner) {
      for (let asset = 0; asset < entries.length; asset++) {
        const entry = entries[asset]
        if (!entry?.qty) continue
        for (const [expiry, qty] of entry.expiries) lots.push([owner, asset, expiry, qty])
      }
    }
    return lots
  }
}
