import { assetIndex, catalog } from './catalog.js'

export const DEFAULT_TICK_INTERVAL_MS = 2_500
export const CHALLENGE_TICKS = 360
export const SUPPLY_INTERVAL = 24
export const INITIAL_CASH = 30_000
export const INITIAL_STOCK = Object.freeze([8, 6, 6, 2, 2, 1, 0])
export const INITIAL_PUBLIC_CASH = 2_000_000
export const NPC_COUNT = 240
export const NPC_INITIAL_CAPACITY = 50
export const NPC_MAX_CAPACITY = 100
export const NPC_EXPANSION_CASH = 65_000
export const LISTING_LIMIT = 8
export const LISTING_SIZE = 10
export const BASE_TAX_BPS = 100
export const MAX_TAX_BPS = 800

export const supplyStrategies = ['bulk_scavenger', 'balanced_runner', 'high_value_hunter'] as const
export type SupplyStrategy = typeof supplyStrategies[number]
export const barterIds = ['barter_ap_ammo', 'barter_ballistic_vest', 'barter_secret_dossier', 'special_offer'] as const
export type BarterId = typeof barterIds[number]
export const eventIds = ['CAPITAL_LEVY', 'ATTRITION_SURGE', 'STATE_DUMP', 'TEMP_TAX', 'SHORTAGE'] as const
export type EventId = typeof eventIds[number]
export const eventDuration: Readonly<Record<EventId, number>> = Object.freeze({
  CAPITAL_LEVY: 48,
  ATTRITION_SURGE: 24,
  SHORTAGE: 48,
  STATE_DUMP: 36,
  TEMP_TAX: 48,
})

const supplyRules = {
  // Weight basic preparation stock heavily. Ammo converts directly into market
  // demand downstream; an economy shipping mostly expensive goods stalls on basics.
  bulk_scavenger: { min: 4, max: 8, weights: [2719, 3344, 2873, 838, 210, 14, 2] },
  balanced_runner: { min: 2, max: 4, weights: [1007, 2140, 2345, 3898, 565, 35, 10] },
  high_value_hunter: { min: 1, max: 2, weights: [1200, 1100, 1000, 2400, 1900, 2100, 300] },
} satisfies Record<SupplyStrategy, { min: number; max: number; weights: number[] }>

/** Each actor and cycle has its own stream, independent of turn order or whether a drop fits. */
export function keyedSeed(seed: number, key: string, cycle: number) {
  let state = (seed ^ 0x811c9dc5) >>> 0
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 0x01000193) >>> 0
  state = Math.imul(state ^ (cycle >>> 0), 0x85ebca6b) >>> 0
  return Math.imul(state ^ Math.floor(cycle / 0x1_0000_0000), 0xc2b2ae35) >>> 0
}

export function makeRandom(seed: number) {
  let state = seed >>> 0
  return (max: number) => {
    state = (state + 0x6d2b79f5) >>> 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 0x1_0000_0000) * max)
  }
}

export type SupplyConditions = Readonly<{
  surgeAsset?: number
  shortageAsset?: number
  surgeAssets?: readonly number[]
  shortageAssets?: readonly number[]
}>

export function drawSupply(seed: number, actorId: string, cycle: number, strategy: SupplyStrategy, market: SupplyConditions = {}) {
  const shortage = (asset: number) => market.shortageAsset === asset || market.shortageAssets?.includes(asset)
  const surge = (asset: number) => market.surgeAsset === asset || market.surgeAssets?.includes(asset)
  const random = makeRandom(keyedSeed(seed, actorId, cycle))
  const { min, max, weights } = supplyRules[strategy]
  // The basic loadout has a heavier low-end tail while keeping its 4–8 range.
  const sampled = min + random(max - min + 1)
  const count = strategy === 'bulk_scavenger' && random(100) < 30 ? min : sampled
  const result = weights.map(() => 0)
  const total = weights.reduce((sum, weight, asset) => sum + (shortage(asset) ? 0 : weight), 0)
  for (let item = 0; item < count && total > 0; item++) {
    let draw = random(total)
    for (let asset = 0; asset < weights.length; asset++) {
      if (shortage(asset)) continue
      draw -= weights[asset]
      if (draw < 0) {
        result[asset]++
        break
      }
    }
  }
  // Arrival quantities are extra stock, not a price override. Rare surges
  // affect only part of the population and never issue a blocked item.
  for (let asset = 0; asset < weights.length; asset++) {
    if (!shortage(asset) && surge(asset) && random(100) < (catalog[asset].tier === 3 ? 12 : 65)) result[asset]++
  }
  return result
}

export const barterSlots = [
  { id: 'barter_ap_ammo', firstRefreshTick: 36, interval: 48, limit: 3 },
  { id: 'barter_ballistic_vest', firstRefreshTick: 48, interval: 48, limit: 2 },
  { id: 'barter_secret_dossier', firstRefreshTick: 60, interval: 72, limit: 2 },
  { id: 'special_offer', firstRefreshTick: 72, interval: 72, limit: 1 },
] as const

export type BarterRecipe = Readonly<{ inputs: readonly number[]; output: number; cashFee: number }>
type Ingredients = Readonly<Partial<Record<typeof catalog[number]['id'], number>>>

function recipe(outputId: typeof catalog[number]['id'], ingredients: Ingredients, targetPercent: number): BarterRecipe {
  const output = assetIndex(outputId)
  const inputs = catalog.map(({ id }) => ingredients[id] ?? 0)
  const cost = catalog.reduce((sum, item, i) => sum + item.referencePrice * inputs[i], 0)
  const minEffectiveCost = Math.ceil(catalog[output].referencePrice * targetPercent / 100)
  return Object.freeze({ inputs: Object.freeze(inputs), output, cashFee: Math.max(0, minEffectiveCost - cost) })
}

const permanent = {
  barter_ap_ammo: recipe('ap_ammo_box', { weapon_parts: 2, circuit_board: 1 }, 98),
  barter_ballistic_vest: recipe('ballistic_vest', { field_medkit: 3, weapon_parts: 2 }, 98),
  barter_secret_dossier: recipe('secret_dossier', { thermal_optic: 1, ballistic_vest: 2, circuit_board: 2 }, 99),
}

const specials = [
  recipe('ap_ammo_box', { weapon_parts: 2, circuit_board: 1 }, 96),
  recipe('ballistic_vest', { weapon_parts: 3, circuit_board: 1 }, 96),
  recipe('thermal_optic', { ballistic_vest: 1, ap_ammo_box: 1 }, 97),
  recipe('secret_dossier', { thermal_optic: 1, ballistic_vest: 2, circuit_board: 3 }, 97),
  recipe('ap_ammo_box', { field_medkit: 1, weapon_parts: 3 }, 97),
]

export function barterRecipe(seed: number, id: BarterId, cycle: number): BarterRecipe {
  if (id !== 'special_offer') return permanent[id]
  // Five is prime, so every stride in [1, 4] visits the whole pool.
  const random = makeRandom(keyedSeed(seed, 'special_offer', 0))
  return specials[(random(5) + (cycle % 5) * (1 + random(4))) % 5]
}

export const recoveryPrice = (asset: number) => Math.floor(catalog[asset].referencePrice * 65 / 100)
export const liquidationFloor = (asset: number) => Math.min(recoveryPrice(asset), Math.floor(catalog[asset].referencePrice * 52 / 100))
export const rushPrice = (asset: number) => Math.floor(catalog[asset].referencePrice * 121 / 100)
export const recoveryQuantity = (asset: number) => [24, 22, 20, 10, 8, 5, 2][asset]
export const rushQuantity = (asset: number) => [22, 20, 18, 9, 7, 5, 2][asset]
