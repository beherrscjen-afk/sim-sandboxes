import type { Level, OrderReason, Receipt, Speed, Trade } from '../engine/types.js'
import { catalog, type CommodityId } from '../game/catalog.js'
import type { WarehouseSnapshot, WarehouseResult } from '../game/warehouse.js'
import type { BarterId, EventId, SupplyStrategy } from '../game/rules.js'

export const SCHEMA_VERSION = 1
export const ENGINE_VERSION = '0.3.0'
export const RULES_VERSION = 'darkzone-economy-v3'
export type Mode = 'challenge' | 'sandbox'
export type SessionOptions = { mode?: Mode; seed?: number; ai?: boolean }
export type ActorRole = 'player' | 'ai'
export type ActionV1 =
  | { type: 'BUY_NOW' | 'SELL_NOW'; payload: { assetId: CommodityId; qty: number; priceLimit?: number } }
  | { type: 'LIST_ITEMS'; payload: { assetId: CommodityId; qty: number; price: number; instanceIds?: number[]; maxFee?: number; minNet?: number; referenceRevision?: number } }
  | { type: 'SET_REST'; payload: { resting: boolean } }
  | { type: 'CANCEL_LISTING'; payload: { assetId: CommodityId; orderId: number } }
  | { type: 'BARTER'; payload: { offerId: BarterId; offerRevision?: number } }
  | { type: 'MOVE_ITEM'; payload: { instanceId: number; zone: 'warehouse' | 'backpack'; x: number; y: number; rotated?: boolean; expectedRevision?: number } }
  | { type: 'ROTATE_ITEM'; payload: { instanceId: number; expectedRevision?: number } }
  | { type: 'SET_SUPPLY_STRATEGY'; payload: { strategy: SupplyStrategy } }
  | { type: 'TRIGGER_EVENT'; payload: { event: EventId; assetId?: CommodityId } }
  | { type: 'SET_TAX'; payload: { bps: number } }
  | { type: 'REFRESH_CONTACT'; payload: { offerId: BarterId } }
  | { type: 'SET_SPEED'; payload: { speed: Speed } }
  | { type: 'AUTO_ORGANIZE_WAREHOUSE' | 'PAUSE' | 'RESUME' | 'STEP'; payload: Record<string, never> }

export type CommandV1 = ActionV1 & { schemaVersion: 1; runId: number; commandId: number }
export const commandReasons = ['applied','invalidEnvelope','staleRun','staleCommand','commandConflict','commandLimit','tickLimit',
  'mustPause','forbidden','challengeEnded','invalidCommand','eventActive','eventTargetRequired','eventUnavailable','staleOffer','barterLimit','missingInputs',
  'inventoryCapacity','warehouseFull','UNKNOWN_ITEM','ITEM_LISTED','STALE_ITEM','INVALID_PLACEMENT','NO_PLACEMENT',
  'invalidQty','invalidTicket','unknownOwner','invalidTimeTax','invalidPrice','selfTrade','filled','partialRest','rested',
  'emptyBook','cancelled','noOrder','orderCap','idCap','cashShort','stockShort','volumeCap','priceLimit',
  'operationMarked','listingLimit','staleQuote','eventCooldown'] as const
export type CommandReason = typeof commandReasons[number]
type WarehouseError = Extract<WarehouseResult, { ok: false }>['reason']
type ExhaustiveReasons = Exclude<OrderReason | WarehouseError, CommandReason>
export const reasonCoverage: ExhaustiveReasons extends never ? true : never = true
export type CommandReceiptV1 = Readonly<{
  commandId: number | null; tick: number; ok: boolean; reason: CommandReason; order?: Readonly<Receipt>; listingFee?: number
}>
export type Quantities = Record<CommodityId, number>
export type LeaderboardRow = { id: string; rank: number; totalValue: number; instantLiquidationValue: number }
export type ActorSnapshot = {
  cash: number; locked: number; stock: Quantities; strategy: SupplyStrategy; pendingStrategy: SupplyStrategy | null
  nextSupplyTick: number; resting: boolean; nextResting: boolean; restLockTick: number; lockedResting: boolean | null; sellable: Quantities
  capacity: number; used: number
  orders: { id: number; assetId: CommodityId; price: number; qty: number; taxBps: number; instanceIds?: number[] }[]
}
export type ContactSnapshot = { id: BarterId; revision: number; nextTick: number; remainingTicks: number; cashFee: number;
  inputs: Quantities; output: CommodityId; remaining: Record<string, number> }
export type ActiveEvent = { event: EventId; assetId: CommodityId | null; endsAt: number }
export type PriceBandV1 = { fromPrice: number; toPrice: number; totalQty: number; playerQty: number;
  bidQty: number; askQty: number; containsOfficialPrice: boolean }
export type MarketSnapshot = { price: number; low: number | null; high: number | null; lastSystemPrice: number | null;
  naturalVolume: number; systemVolume: number;
  officialPrice: number; minListingPrice: number; maxListingPrice: number; referenceRevision: number
  bids: Level[]; asks: Level[]; depthBandWidth: number; depthBands: readonly PriceBandV1[] }
export type DeepReadonly<T> = { readonly [K in keyof T]: DeepReadonly<T[K]> }
export type SnapshotV1 = DeepReadonly<{
  schemaVersion: 1; rulesVersion: typeof RULES_VERSION; runId: number; revision: number; tick: number; lastEventSeq: number
  seed: number; mode: Mode; running: boolean; speed: Speed; defaultTickIntervalMs: number; endTick: number | null; ended: boolean
  manualEventsTriggered: boolean
  catalog: typeof catalog
  markets: Record<CommodityId, MarketSnapshot>
  player: ActorSnapshot & { warehouse: WarehouseSnapshot }
  ai: ActorSnapshot | null
  contacts: ContactSnapshot[]
  leaderboard: { top: LeaderboardRow[]; player: LeaderboardRow; ai: LeaderboardRow | null; nearby: LeaderboardRow[]; total: number }
  economy: { money: number; taxes: number; taxPool: number; publicCash: number; baseTaxBps: number; taxBps: number;
    produced: Quantities; consumed: Quantities; publicAvailable: number; publicFrozen: number; publicSealed: number;
    publicStock: Quantities; listingFees: number; participantCash: number }
  activeEvents: ActiveEvent[]
  eventReadyAt: Record<EventId, number>
  stats: { barters: Record<BarterId, number>; skippedDrops: number; expansions: number; prepValue: number;
    emergencyValue: number; prepCompleted: number; prepFailed: number; restRounds: number;
    recycled: number; levied: number; attritionUnits: number }
}>
export type WorldEvent =
  | { type: 'TRADE'; payload: Omit<Trade,'tick'> & { assetId: CommodityId; system: boolean;
      source: 'market' | 'preparation' | 'recovery' | 'stateDump'; officialPrice: number } }
  | { type: 'COMMAND'; payload: { actor: ActorRole; receipt: CommandReceiptV1 } }
  | { type: 'SUPPLY_DROP_SKIPPED'; payload: { id: string; reason: 'WAREHOUSE_FULL' | 'INSUFFICIENT_PREPARATION' } }
  | { type: 'SUPPLY_DROP'; payload: { id: string; goods: Quantities } }
  | { type: 'CONTACT_REFRESH'; payload: { id: BarterId; revision: number } }
  | { type: 'BARTER_COMPLETED'; payload: { actor: string; offerId: BarterId } }
  | { type: 'WAREHOUSE_EXPANDED'; payload: { id: string; capacity: number } }
  | { type: 'EVENT_STARTED' | 'EVENT_ENDED'; payload: ActiveEvent }
  | { type: 'CHALLENGE_ENDED'; payload: { rank: number; totalValue: number } }
  | { type: 'OPERATION_RESTED'; payload: { id: string } }
  | { type: 'PREPARATION'; payload: { id: string; consumed: Quantities; missing: Quantities; spent: number; emergency: number } }
  | { type: 'PUBLIC_REBATE'; payload: { amount: number } }
export type EventV1 = DeepReadonly<WorldEvent & { schemaVersion: 1; runId: number; tick: number; seq: number; causeId: number | null }>
export type EventPageV1 =
  | { status: 'ok'; runId: number; events: readonly EventV1[]; lastEventSeq: number }
  | { status: 'resync'; runId: number; lastEventSeq: number }
export type ReplayInputV1 = { tick: number; commandId: number; actor: ActorRole; action: ActionV1 }
export type CheckpointV1 = { tick: number; digest: string }
export type ReplaySegmentV1 = DeepReadonly<{
  index: number; start: CheckpointV1; inputs: ReplayInputV1[]; end: CheckpointV1
}>
export type ReplayV1 = DeepReadonly<{
  schemaVersion: 1; engineVersion: string; rulesVersion: string; options: Required<SessionOptions>
  manualEventsTriggered: boolean; segments: ReplaySegmentV1[]; final: CheckpointV1
  result: LeaderboardRow | null
}>
