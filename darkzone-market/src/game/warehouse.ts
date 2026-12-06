import { assetIndex, catalog, type Commodity, type CommodityId } from './catalog.js'

export const WAREHOUSE_WIDTH = 10
export const BACKPACK_SIZE = 4
export const EXPANSION_CASH = Object.freeze([65_000, 100_000] as const)
type Rows = 10 | 15 | 20
export type ItemZone = 'warehouse' | 'backpack'
type Coordinates = { x: number; y: number }
type ItemData = {
  instanceId: number
  assetId: CommodityId
  width: number
  height: number
  rotated: boolean
  revision: number
  sellableAtTick: number
}

export type ItemPlacement = Readonly<ItemData & (
  | ({ zone: ItemZone } & Coordinates)
  | { zone: 'listed'; x: null; y: null }
)>
type Location = { zone: ItemZone } & Coordinates & Pick<ItemData, 'width' | 'height' | 'rotated'>
type WarehouseError = 'UNKNOWN_ITEM' | 'ITEM_LISTED' | 'STALE_ITEM' | 'INVALID_PLACEMENT' | 'NO_PLACEMENT'
export type WarehouseResult = Readonly<
  | { ok: false; reason: WarehouseError }
  | { ok: true; item?: ItemPlacement; reclaimed?: number }
>

export type WarehouseSnapshot = Readonly<{
  warehouse: Readonly<{ width: typeof WAREHOUSE_WIDTH; height: Rows }>
  backpack: Readonly<{ width: typeof BACKPACK_SIZE; height: typeof BACKPACK_SIZE }>
  items: readonly ItemPlacement[]
  warehouseGridUsedSlots: number
  backpackUsedSlots: number
  listedUsedSlots: number
  totalQuotaUsed: number
  capacity: 100 | 150 | 200
  nextExpansionCash: number | null
}>

export type WarehouseReplayState = WarehouseSnapshot & Readonly<{ lastInstanceId: number }>
const area = (item: { width: number; height: number }) => item.width * item.height
const nonnegative = (n: number) => Number.isSafeInteger(n) && n >= 0
const capacities = { 10: 100, 15: 150, 20: 200 } as const

function itemSize(item: Commodity, rotated: boolean) {
  return { width: rotated ? item.height : item.width, height: rotated ? item.width : item.height }
}

class Grid {
  private readonly cells: Uint8Array

  constructor(readonly width: number, readonly height: number) {
    this.cells = new Uint8Array(width * height)
  }

  fits(rect: Coordinates & { width: number; height: number }) {
    if (!nonnegative(rect.x) || !nonnegative(rect.y) || rect.x + rect.width > this.width ||
        rect.y + rect.height > this.height) return false
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        if (this.cells[y * this.width + x]) return false
      }
    }
    return true
  }

  mark(rect: Coordinates & { width: number; height: number }) {
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) this.cells[y * this.width + x] = 1
    }
  }

  nextLocation(item: Commodity, zone: ItemZone): Location | undefined {
    const rotations = item.width === item.height ? [false] : [false, true]
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        for (const rotated of rotations) {
          const location = { zone, x, y, rotated, ...itemSize(item, rotated) }
          if (this.fits(location)) return location
        }
      }
    }
  }
}

const byShape = (a: ItemPlacement, b: ItemPlacement) =>
  area(b) - area(a) || assetIndex(a.assetId) - assetIndex(b.assetId) || a.instanceId - b.instanceId

function pack(items: readonly ItemPlacement[], zone: ItemZone, width: number, height: number) {
  const grid = new Grid(width, height)
  const result = new Map<number, Location>()
  for (const item of [...items].sort(byShape)) {
    const definition = catalog[assetIndex(item.assetId)]
    // Squares use aligned 2x2 blocks. Dominoes then use the remaining
    // vertical pairs and the final odd row horizontally. Singles fill gaps.
    let location: Location | undefined
    if (area(item) === 1) location = grid.nextLocation(definition, zone)
    else {
      const stepX = area(item) === 4 ? 2 : 1
      const addAt = (x: number, y: number, rotated: boolean) => {
        const candidate = { zone, x, y, rotated, ...itemSize(definition, rotated) }
        if (grid.fits(candidate)) location = candidate
      }
      for (let y = 0; y + 1 < height && !location; y += 2) {
        for (let x = 0; x < width && !location; x += stepX) addAt(x, y, false)
      }
      if (area(item) === 2 && height % 2 === 1 && !location) {
        for (let x = 0; x < width && !location; x += 2) addAt(x, height - 1, true)
      }
    }
    if (!location) return null
    grid.mark(location)
    result.set(item.instanceId, location)
  }
  return result
}

const backpack = Object.freeze({ width: BACKPACK_SIZE, height: BACKPACK_SIZE })

export class Warehouse {
  private rows: Rows = 10
  private lastInstanceId = 0
  private items = new Map<number, ItemPlacement>()

  clone() {
    const copy = new Warehouse()
    copy.rows = this.rows
    copy.lastInstanceId = this.lastInstanceId
    // Entries are immutable. Each copy owns its instance map.
    copy.items = new Map(this.items)
    return copy
  }

  get capacity(): 100 | 150 | 200 {
    return capacities[this.rows]
  }

  private get nextExpansionCash() {
    return this.rows === 10 ? EXPANSION_CASH[0] : this.rows === 15 ? EXPANSION_CASH[1] : null
  }

  expand(cash: number) {
    if (!nonnegative(cash)) return false
    const nextRows = cash >= EXPANSION_CASH[1] ? 20 : cash >= EXPANSION_CASH[0] ? 15 : 10
    if (nextRows <= this.rows) return false
    this.rows = nextRows
    return true
  }

  private usage() {
    const used = { warehouse: 0, backpack: 0, listed: 0 }
    for (const item of this.items.values()) used[item.zone] += area(item)
    return used
  }

  find(id: number) {
    return this.items.get(id)
  }

  itemsFor(asset: number, qty: number, eligibleAt?: number) {
    if (!catalog[asset] || !nonnegative(asset) || !nonnegative(qty) || qty === 0) return []
    const result: number[] = []
    for (const item of this.items.values()) {
      if (item.zone !== 'warehouse' || item.assetId !== catalog[asset].id) continue
      if (eligibleAt !== undefined && item.sellableAtTick > eligibleAt) continue
      result.push(item.instanceId)
      if (result.length === qty) break
    }
    return result
  }

  private grid(zone: ItemZone, skip?: number) {
    const grid = zone === 'warehouse' ? new Grid(WAREHOUSE_WIDTH, this.rows) : new Grid(BACKPACK_SIZE, BACKPACK_SIZE)
    for (const item of this.items.values()) {
      if (item.zone === zone && item.instanceId !== skip) grid.mark(item)
    }
    return grid
  }

  add(asset: number, qty: number, sellableAtTick = 0) {
    if (!nonnegative(asset) || asset >= catalog.length) return false
    return this.addBatch(catalog.map((_, index) => index === asset ? qty : 0), sellableAtTick)
  }

  fitCount(asset: number, limit: number) {
    const item = catalog[asset]
    if (!item || !nonnegative(limit)) return 0
    const used = this.usage()
    const room = this.capacity - used.warehouse - used.backpack - used.listed
    const available = Math.min(limit, Math.floor(room / area(item)), Number.MAX_SAFE_INTEGER - this.lastInstanceId)
    if (available === 0) return 0
    const grid = this.grid('warehouse')
    for (let count = 0; count < available; count++) {
      const location = grid.nextLocation(item, 'warehouse')
      if (!location) return count
      grid.mark(location)
    }
    return available
  }

  addBatch(counts: readonly number[], sellableAtTick = 0) {
    if (counts.length !== catalog.length || !nonnegative(sellableAtTick)) return false
    const incoming: Commodity[] = []
    for (const [asset, item] of catalog.entries()) {
      const qty = counts[asset]
      if (!nonnegative(qty) || qty > this.capacity) return false
      for (let i = 0; i < qty; i++) incoming.push(item)
    }
    const used = this.usage()
    if (incoming.reduce((sum, item) => sum + area(item), used.warehouse + used.backpack + used.listed) > this.capacity ||
        !nonnegative(this.lastInstanceId + incoming.length)) return false
    if (!incoming.length) return true
    const grid = this.grid('warehouse')
    const placed: ItemPlacement[] = []
    incoming.sort((a, b) => area(b) - area(a) || assetIndex(a.id) - assetIndex(b.id))
    for (const item of incoming) {
      const location = grid.nextLocation(item, 'warehouse')
      if (!location) return false
      grid.mark(location)
      placed.push(Object.freeze({
        instanceId: this.lastInstanceId + placed.length + 1, assetId: item.id, revision: 0, sellableAtTick, ...location,
      }))
    }
    this.lastInstanceId += placed.length
    for (const item of placed) this.items.set(item.instanceId, item)
    return true
  }

  private selected(ids: readonly number[], accept: (item: ItemPlacement) => boolean) {
    if (!ids.length || ids.length > this.capacity || new Set(ids).size !== ids.length) return null
    const result: ItemPlacement[] = []
    for (const id of ids) {
      const item = this.items.get(id)
      if (!item || !accept(item)) return null
      result.push(item)
    }
    return result
  }

  private replace(item: ItemPlacement, location: Location | { zone: 'listed'; x: null; y: null }) {
    const data = { ...item, ...location }
    const changed = item.zone !== data.zone || item.x !== data.x || item.y !== data.y || item.rotated !== data.rotated
    if (!changed) return item
    const next: ItemPlacement = Object.freeze({ ...data, revision: item.revision + 1 })
    this.items.set(item.instanceId, next)
    return next
  }

  take(asset: number, qty: number, eligibleAt = 0) {
    if (!nonnegative(qty) || !nonnegative(asset) || asset >= catalog.length) return false
    if (qty === 0) return true
    const matching = this.itemsFor(asset, qty, eligibleAt)
    return matching.length === qty && this.removeGrid(matching)
  }

  availableForOperations(asset: number, includeBackpack = true) {
    let qty = 0
    const id = catalog[asset]?.id
    for (const item of this.items.values()) {
      if (item.assetId === id && (item.zone === 'warehouse' || (includeBackpack && item.zone === 'backpack'))) qty++
    }
    return qty
  }

  consumeForOperations(asset: number, qty: number, tick: number, includeBackpack = true) {
    if (!catalog[asset] || !nonnegative(qty) || !nonnegative(tick)) return false
    if (!qty) return true
    const marked: ItemPlacement[] = []
    const ordinary: ItemPlacement[] = []
    for (const item of this.items.values()) {
      if (item.assetId !== catalog[asset].id || !(item.zone === 'warehouse' || (includeBackpack && item.zone === 'backpack'))) continue
      if (item.sellableAtTick > tick) marked.push(item)
      else ordinary.push(item)
    }
    if (marked.length + ordinary.length < qty) return false
    marked.sort((a, b) => a.sellableAtTick - b.sellableAtTick || a.instanceId - b.instanceId)
    for (const item of marked.concat(ordinary).slice(0, qty)) this.items.delete(item.instanceId)
    return true
  }

  removeGrid(ids: readonly number[]) {
    const items = this.selected(ids, (item) => item.zone === 'warehouse')
    if (!items) return false
    for (const item of items) this.items.delete(item.instanceId)
    return true
  }

  list(ids: readonly number[], tick = 0) {
    const items = this.selected(ids, (item) => item.zone === 'warehouse' && item.sellableAtTick <= tick)
    if (!items) return false
    for (const item of items) this.replace(item, { zone: 'listed', x: null, y: null })
    return true
  }

  // Restore unfilled items after an attempted listing failed to rest.
  // Rejected listings leave both the original coordinates and revisions intact.
  restoreListing(placements: readonly ItemPlacement[]) {
    const grid = this.grid('warehouse')
    for (const placement of placements) {
      const item = this.items.get(placement.instanceId)
      if (placement.zone !== 'warehouse' || !item || item.zone !== 'listed' || item.assetId !== placement.assetId ||
          item.rotated !== placement.rotated || item.width !== placement.width || item.height !== placement.height ||
          item.revision !== placement.revision + 1 || !grid.fits(placement)) return false
      grid.mark(placement)
    }
    for (const placement of placements) this.items.set(placement.instanceId, placement)
    return true
  }

  unlist(ids: readonly number[]) {
    const items = this.selected(ids, (item) => item.zone === 'listed')
    if (!items) return false
    const grid = this.grid('warehouse')
    const placements: Location[] = []
    for (const item of items.sort(byShape)) {
      const location = grid.nextLocation(catalog[assetIndex(item.assetId)], 'warehouse')
      if (!location) return false
      grid.mark(location)
      placements.push(location)
    }
    items.forEach((item, i) => this.replace(item, placements[i]))
    return true
  }

  sold(ids: readonly number[]) {
    const items = this.selected(ids, (item) => item.zone === 'listed')
    if (!items) return false
    for (const item of items) this.items.delete(item.instanceId)
    return true
  }

  move(id: number, zone: ItemZone, x: number, y: number, rotated?: boolean, expectedRevision?: number): WarehouseResult {
    const item = this.items.get(id)
    if (!item) return { ok: false, reason: 'UNKNOWN_ITEM' }
    if (expectedRevision !== undefined && expectedRevision !== item.revision) return { ok: false, reason: 'STALE_ITEM' }
    if (item.zone === 'listed') return { ok: false, reason: 'ITEM_LISTED' }
    const orientation = rotated ?? item.rotated
    if ((zone !== 'warehouse' && zone !== 'backpack') || typeof orientation !== 'boolean') {
      return { ok: false, reason: 'INVALID_PLACEMENT' }
    }
    const location = { zone, x, y, rotated: orientation, ...itemSize(catalog[assetIndex(item.assetId)], orientation) }
    const grid = this.grid(zone, id)
    if (!grid.fits(location)) return { ok: false, reason: 'INVALID_PLACEMENT' }
    return { ok: true, item: this.replace(item, location) }
  }

  rotate(id: number, expectedRevision?: number): WarehouseResult {
    const item = this.items.get(id)
    if (!item) return { ok: false, reason: 'UNKNOWN_ITEM' }
    if (expectedRevision !== undefined && expectedRevision !== item.revision) return { ok: false, reason: 'STALE_ITEM' }
    if (item.zone === 'listed') return { ok: false, reason: 'ITEM_LISTED' }
    return this.move(id, item.zone, item.x, item.y, !item.rotated, expectedRevision)
  }

  organize(): WarehouseResult {
    const items = [...this.items.values()]
    const main = items.filter((item) => item.zone === 'warehouse')
    const staged = items.filter((item) => item.zone === 'backpack').sort(byShape)
    const leftovers: ItemPlacement[] = []
    // For this shape set an even-width grid is packable iff there is room
    // by area and the squares fit in the number of aligned 2x2 blocks.
    const maxSquares = (WAREHOUSE_WIDTH / 2) * Math.floor(this.rows / 2)
    let mainArea = main.reduce((sum, item) => sum + area(item), 0)
    let squares = main.filter((item) => area(item) === 4).length
    for (const item of staged) {
      if (mainArea + area(item) > this.capacity || (area(item) === 4 && squares === maxSquares)) {
        leftovers.push(item)
        continue
      }
      main.push(item)
      mainArea += area(item)
      if (area(item) === 4) squares++
    }
    const mainPlan = pack(main, 'warehouse', WAREHOUSE_WIDTH, this.rows)
    const backpackPlan = pack(leftovers, 'backpack', BACKPACK_SIZE, BACKPACK_SIZE)
    if (!mainPlan || !backpackPlan) return { ok: false, reason: 'NO_PLACEMENT' }
    for (const [id, location] of [...mainPlan, ...backpackPlan]) this.replace(this.items.get(id)!, location)
    return { ok: true, reclaimed: staged.length - leftovers.length }
  }

  snapshot(): WarehouseSnapshot {
    const used = this.usage()
    return Object.freeze({
      warehouse: Object.freeze({ width: WAREHOUSE_WIDTH, height: this.rows }),
      backpack,
      items: Object.freeze([...this.items.values()]),
      warehouseGridUsedSlots: used.warehouse,
      backpackUsedSlots: used.backpack,
      listedUsedSlots: used.listed,
      totalQuotaUsed: used.warehouse + used.backpack + used.listed,
      capacity: this.capacity,
      nextExpansionCash: this.nextExpansionCash,
    })
  }

  replayState(): WarehouseReplayState {
    return { ...this.snapshot(), lastInstanceId: this.lastInstanceId }
  }

  audit(free: readonly number[], held: readonly number[], tick = Number.MAX_SAFE_INTEGER) {
    if (free.length !== catalog.length || held.length !== catalog.length) throw new Error('Invalid inventory dimensions')
    const freeCounts = catalog.map(() => 0)
    const listedCounts = catalog.map(() => 0)
    const mainGrid = new Grid(WAREHOUSE_WIDTH, this.rows)
    const backpackGrid = new Grid(BACKPACK_SIZE, BACKPACK_SIZE)
    let used = 0
    for (const [id, item] of this.items) {
      const asset = assetIndex(item.assetId)
      if (asset < 0 || id !== item.instanceId || !nonnegative(id) || id < 1 || id > this.lastInstanceId ||
          !nonnegative(item.revision) || !nonnegative(item.sellableAtTick)) throw new Error('Invalid item instance')
      const size = itemSize(catalog[asset], item.rotated)
      if (item.width !== size.width || item.height !== size.height) throw new Error('Invalid item dimensions')
      used += area(item)
      if (item.zone === 'listed') {
        if (item.x !== null || item.y !== null || item.sellableAtTick > tick) throw new Error('Invalid listed item')
        listedCounts[asset]++
      } else {
        const grid = item.zone === 'warehouse' ? mainGrid : backpackGrid
        if (!grid.fits(item)) throw new Error('Invalid or overlapping item placement')
        grid.mark(item)
        freeCounts[asset]++
      }
    }
    if (used > this.capacity || freeCounts.some((qty, i) => qty !== free[i] || listedCounts[i] !== held[i])) {
      throw new Error('Warehouse and ledger inventories disagree')
    }
  }
}
