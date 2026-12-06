import type { CommandReceiptV1, EventV1, LeaderboardRow, SnapshotV1 } from '../src/index.js'
import { commodityIds } from '../src/game/catalog.js'
import { barterIds } from '../src/game/rules.js'
import { dictionaries, translateReason, type Language } from '../src/presentation/index.js'

const missing = '—'
const numeric = (value: number | null | undefined) => value ?? missing
const bps = (value: number) => (value / 100).toFixed(2) + '%'
const lines = (...parts: (string | false)[]) => parts.filter(Boolean).join('\n')
type Expansion = Extract<EventV1, { type: 'WAREHOUSE_EXPANDED' }>

export function traderName(lang: Language, id: string) {
  const t = dictionaries[lang].labels
  if (id === 'player') return t.human
  if (id === 'ai') return t.ai
  const n = /\d+$/.exec(id)?.[0]
  return n ? `${t.npc} ${n}` : t.npc
}

export function receiptText(lang: Language, receipt: CommandReceiptV1) {
  const t = dictionaries[lang].labels
  const label = translateReason(lang, receipt.reason)
  const fee = receipt.listingFee === undefined ? '' : ` · ${t.listingFee} ${receipt.listingFee}`
  return receipt.order
    ? `${label} · ${t.fill} ${receipt.order.filled} · ${t.left} ${receipt.order.remaining}${fee}`
    : label + fee
}

export function leaderboardText(s: SnapshotV1, lang: Language) {
  const t = dictionaries[lang].labels
  const { top, player, ai, nearby, total } = s.leaderboard
  const rows = new Map<string, LeaderboardRow>()
  for (const row of [...top, ...nearby, player, ...(ai ? [ai] : [])]) rows.set(row.id, row)
  return lines(
    `${t.leaderboard} (${t.participants} ${total})`,
    [t.rank, t.actor, t.wealth, t.liquidation].join(' | '),
    ...[...rows.values()].sort((a, b) => a.rank - b.rank).map(row =>
      [row.rank, traderName(lang, row.id), row.totalValue, row.instantLiquidationValue].join(' | ')),
  )
}

export function reportText(s: SnapshotV1, lang: Language, upgrades: readonly Expansion[]) {
  const { labels: t, goods } = dictionaries[lang]
  return lines(
    `${t.title} · ${t.report}`,
    `${t.seed} ${s.seed} · ${t.tick} ${s.tick}/${numeric(s.endTick)} · ${t.manualEvents} ${s.manualEventsTriggered ? t.yes : t.no}`,
    leaderboardText(s, lang),
    [t.name, t.official, t.high, t.low, t.close, t.naturalVolume, t.systemVolume].join(' | '),
    ...commodityIds.map(id => {
      const m = s.markets[id]
      return [goods[id], m.officialPrice, numeric(m.high), numeric(m.low), m.price, m.naturalVolume, m.systemVolume].join(' | ')
    }),
    `${t.barters} · ${barterIds.map(id => `${t[id]} ${s.stats.barters[id]}`).join(' / ')}`,
    `${t.skipped} ${s.stats.skippedDrops} · ${t.expansions} ${s.stats.expansions}`,
    ...upgrades.map(e => `  ${t.tick} ${e.tick} · ${traderName(lang, e.payload.id)} → ${e.payload.capacity}`),
    `${t.totalMoney} ${s.economy.money} · ${t.publicCash} ${s.economy.publicCash} · ${t.fees} ${s.economy.taxes}`,
    `${t.publicAvailable} ${s.economy.publicAvailable} · ${t.publicFrozen} ${s.economy.publicFrozen} · ${t.publicSealed} ${s.economy.publicSealed}`,
    `${t.check} ${t.passed}`,
  )
}

export function statusText(s: SnapshotV1, lang: Language) {
  const t = dictionaries[lang].labels
  const { player, tick } = s
  return lines(
    `${t[s.mode]} · ${t.tick} ${tick}${s.endTick === null ? '' : '/' + s.endTick} · ${s.ended ? t.finished : s.running ? t.running : t.paused} · ${s.speed}×`,
    `${t.cash} ${player.cash} · ${t.locked} ${player.locked} · ${t.rank} ${s.leaderboard.player.rank}/${s.leaderboard.total}`,
    `${t.strategy} ${t[player.strategy]}${player.pendingStrategy ? ' (' + t.pending + ' ' + t[player.pendingStrategy] + ')' : ''} · ${t.nextSupply} ${Math.max(0, player.nextSupplyTick - tick)}`,
    `${t.restState} ${player.nextResting ? t.restOn : t.restOff} · ${t.restLock} ${player.restLockTick}`,
    `${t.baseTax} ${bps(s.economy.baseTaxBps)} · ${t.liveTax} ${bps(s.economy.taxBps)}`,
    ...s.activeEvents.map(({ event, assetId, endsAt }) => `${t[event]}${assetId ? ' · ' + dictionaries[lang].goods[assetId] : ''} · ${t.activeUntil} ${endsAt}`),
  )
}

export function marketText(s: SnapshotV1, lang: Language) {
  const { labels: t, goods } = dictionaries[lang]
  return lines(
    t.market,
    [t.name, t.official, t.listingRange, t.last, t.bid, t.ask, t.qty].join(' | '),
    ...commodityIds.map(id => {
      const m = s.markets[id]
      return [goods[id], m.officialPrice, `${m.minListingPrice}–${m.maxListingPrice}`, m.price, numeric(m.bids[0]?.price),
        numeric(m.asks[0]?.price), s.player.stock[id]].join(' | ')
    }),
  )
}

export function ordersText(s: SnapshotV1, lang: Language) {
  const { labels: t, goods } = dictionaries[lang]
  return lines(
    t.orders,
    [t.orderId, t.name, t.qty, t.price, t.tax].join(' | '),
    ...s.player.orders.map(o => [o.id, goods[o.assetId], o.qty, o.price, bps(o.taxBps)].join(' | ')),
    !s.player.orders.length && t.none,
  )
}

export function contactsText(s: SnapshotV1, lang: Language) {
  const { labels: t, goods } = dictionaries[lang]
  return lines(
    t.contacts,
    ...s.contacts.map(offer => {
      const inputs = commodityIds.filter(id => offer.inputs[id] > 0).map(id => `${offer.inputs[id]}×${goods[id]}`)
      if (offer.cashFee) inputs.push(`${t.fee} ${offer.cashFee}`)
      return `${t[offer.id]} · ${inputs.join(' + ')} → ${goods[offer.output]} · ${t.uses} ${numeric(offer.remaining.player)} · ${t.refresh} ${offer.remainingTicks}`
    }),
  )
}

export function warehouseText(s: SnapshotV1, lang: Language) {
  const { labels: t, goods } = dictionaries[lang]
  const w = s.player.warehouse
  const maxIdWidth = Math.max(2, ...w.items.map(item => String(item.instanceId).length))
  const sections: string[] = []
  for (const zone of ['warehouse', 'backpack'] as const) {
    const { width, height } = w[zone]
    const grid = Array.from({ length: height }, () => Array(width).fill('.'))
    for (const item of w.items) {
      if (item.zone !== zone) continue
      for (let y = item.y; y < item.y + item.height; y++)
        for (let x = item.x; x < item.x + item.width; x++) grid[y][x] = item.instanceId
    }
    const cell = (x: string | number) => String(x).padStart(maxIdWidth)
    sections.push(t[zone])
    sections.push('    ' + Array.from({ length: width }, (_, ix) => cell(ix)).join(' '))
    sections.push(...grid.map((row, iy) => String(iy).padStart(2) + '  ' + row.map(cell).join(' ')))
  }
  return lines(
    `${t.capacity} ${w.totalQuotaUsed}/${w.capacity} · ${t.warehouse} ${w.warehouseGridUsedSlots} · ${t.backpack} ${w.backpackUsedSlots} · ${t.listed} ${w.listedUsedSlots}`,
    `${t.expansion} ${numeric(w.nextExpansionCash)}`,
    ...sections,
    [t.instance, t.name, t.location].join(' | '),
    ...w.items.map(item => `#${item.instanceId} · ${goods[item.assetId]} · ${t[item.zone]} ${item.x === null ? '' : `(${item.x},${item.y})`} ${item.width}×${item.height}${item.rotated ? ' · ' + t.rotated : ''}${
      (item.sellableAtTick ?? 0) > s.tick ? ` · ${t.marked} · ${t.markTicks} ${item.sellableAtTick! - s.tick}` : ''}`),
  )
}

export function eventText(e: EventV1, lang: Language): string {
  const { labels: t, goods } = dictionaries[lang]
  const prefix = `${t.tick} ${e.tick} · ${t[e.type]}`
  switch (e.type) {
    case 'TRADE':
      return `${prefix} · ${goods[e.payload.assetId]} ${e.payload.qty}×${e.payload.price}${e.payload.system ? ' · ' + t.systemVolume : ''}`
    case 'COMMAND':
      return `${prefix} · ${traderName(lang, e.payload.actor)} · ${receiptText(lang, e.payload.receipt)}`
    case 'SUPPLY_DROP':
      return `${prefix} · ${traderName(lang, e.payload.id)} · ${commodityIds.filter(id => e.payload.goods[id]).map(id => goods[id] + '×' + e.payload.goods[id]).join(' / ')}`
    case 'SUPPLY_DROP_SKIPPED':
      return `${prefix} · ${traderName(lang, e.payload.id)} · ${translateReason(lang, e.payload.reason)}`
    case 'CONTACT_REFRESH':
      return `${prefix} · ${t[e.payload.id]}`
    case 'BARTER_COMPLETED':
      return `${prefix} · ${traderName(lang, e.payload.actor)} · ${t[e.payload.offerId]}`
    case 'WAREHOUSE_EXPANDED':
      return `${prefix} · ${traderName(lang, e.payload.id)} → ${e.payload.capacity}`
    case 'EVENT_STARTED':
    case 'EVENT_ENDED':
      return `${prefix} · ${t[e.payload.event]}${e.payload.assetId ? ' · ' + goods[e.payload.assetId] : ''}`
    case 'CHALLENGE_ENDED':
      return `${prefix} · ${t.rank} ${e.payload.rank} · ${t.wealth} ${e.payload.totalValue}`
    case 'OPERATION_RESTED':
      return `${prefix} · ${traderName(lang, e.payload.id)}`
    case 'PREPARATION': {
      const items = commodityIds.filter(id => e.payload.consumed[id]).map(id => goods[id] + '×' + e.payload.consumed[id])
      return `${prefix} · ${traderName(lang, e.payload.id)} · ${items.join(' / ') || t.none} · ${t.spent} ${e.payload.spent}`
    }
    case 'PUBLIC_REBATE':
      return `${prefix} · ${e.payload.amount}`
  }
}
