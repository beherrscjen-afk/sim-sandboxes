export type Asset = 0 | 1 | 2
export type Side = 'buy' | 'sell'
export type Ticket = { asset: Asset; side: Side; kind: 'market' | 'limit'; price?: number; qty: number }
export type Receipt = {
  ok: boolean
  filled: number
  remaining: number
  reason: OrderReason
  cancelledRemainder?: boolean
  id?: number
  asset?: Asset
}
export type Trade = { tick: number; side: Side; price: number; qty: number }
export type Level = { price: number; qty: number }
export const assets = [0, 1, 2] as const
export const reference = [12000, 1800, 320] as const
export type OrderReason = 'invalidQty' | 'invalidTicket' | 'unknownOwner' | 'invalidTimeTax' | 'invalidPrice' | 'selfTrade' | 'filled' | 'partialRest' | 'rested' | 'emptyBook' | 'cancelled' | 'noOrder' | 'orderCap' | 'idCap' | 'cashShort' | 'stockShort' | 'volumeCap' | 'invalidAsset' | 'queueFull' | 'invalidCommand'
export type Shock = 'mint' | 'drop' | 'tax' | 'panic'
export type Command =
  | { type: 'order'; ticket: Ticket }
  | { type: 'cancel'; asset: Asset; id: number }
  | { type: 'shock'; shock: Shock; delta?: 1 | -1 }
export type Candle = {
  tick: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}
export type Market = { price: number; candles: Candle[]; trades: Trade[]; bids: Level[]; asks: Level[] }
export type Macro = {
  shocks: Record<Shock, number>
  money: number
  inflation: number | null
  taxes: number
  recycled: number
  publicCash: number
  minted: number
  taxBps: number
  liquidity: 'normal' | 'thin' | 'exhausted'
  produced: number[]
  consumed: number[]
  volume: number[]
}
export type Distribution = {
  gini: number | null
  bankruptcy: number | null
  ranking: { name: string; nav: number }[]
}
export type Stats = { nav: number; drawdown: number | null; bankruptcy: number | null }
export type Comparison = {
  kelly: Stats
  aggressive: Stats
  history: { tick: number; kelly: number; aggressive: number }[]
}
export type Player = {
  cash: number
  locked: number
  stock: number[]
  reserved: number[]
  nav: number
  pnl: number
  orders: (Level & { id: number; asset: Asset; side: Side })[]
}

export type PolicyError = 'timeout' | 'network' | 'invalidResponse'
export type EventMessage =
  | { kind:'start'; seed:number }
  | { kind:'order'; receipt:Receipt }
  | { kind:'mint'; amount:number; level:number }
  | { kind:'shockLimit' | 'shockExpired'; shock:Shock }
  | { kind:'shockChanged'; shock:Shock; level:number; duration:number }
  | { kind:'retireUnavailable' }
  | { kind:'mintUnavailable' }
  | { kind:'rebate'; amount:number }
  | { kind:'drought'; asset:Asset; side:Side }
  | { kind:'support'; owner:string; asset:Asset; amount:number; side:Side }
  | { kind:'raid'; owner:string; won:boolean }
  | { kind:'policyStatus'; status:'off'|'missingKey'|'missingSettings'|'invalidEndpoint'|'ready' }
  | { kind:'policyLive'; bias:number }
  | { kind:'policyError'; error:PolicyError | 'http'; status?:number }
export type LogEvent = (message:EventMessage)=>void
export type EventLine = { tick:number; message:EventMessage }
export type PolicyConfig = { enabled:boolean; key?:string; endpoint?:string; model?:string }

export type Speed = 1 | 2 | 5
export type Policy = { enabled: boolean; hasKey: boolean; endpoint: string; model: string; mode: 'off' | 'local' | 'pending' | 'live' }
type Immutable<T> = { readonly [K in keyof T]: Immutable<T[K]> }
export type Snapshot = Immutable<{
  runId: number
  version: number
  tick: number
  running: boolean
  speed: Speed
  seed: number
  markets: Market[]
  macro: Macro
  distribution: Distribution
  comparison: Comparison
  player: Player
  events: EventLine[]
  policy: Policy
  receipt: Receipt | null
}>
