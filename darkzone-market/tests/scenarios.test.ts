import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketSession } from '../src/engine/session.js'
import { catalog } from '../src/game/catalog.js'
import { CHALLENGE_TICKS, DEFAULT_TICK_INTERVAL_MS, NPC_COUNT, SUPPLY_INTERVAL } from '../src/game/rules.js'
import type { ActionV1 } from '../src/protocol/v1.js'

function sender(session: MarketSession) {
  let nextId = 0
  return (action: ActionV1, actor: 'player' | 'ai' = 'player') => {
    const command = { schemaVersion: 1, runId: session.runId, commandId: ++nextId, ...action }
    return actor === 'player' ? session.dispatch(command) : session.dispatchAI(command)
  }
}

test('ten default challenges have real trading windows and quiet ticks without automatic disasters', () => {
  const length = catalog.map(({ tier }) => tier === 1 ? 60 : tier === 2 ? 120 : CHALLENGE_TICKS)
  const covered = catalog.map(() => 0)
  const quietTicks: number[] = []
  let totalNaturalUnits = 0
  let withinNormalPriceBand = 0
  let nearRefreshNaturalUnits = 0
  let nearRefreshWithinBand = 0
  for (let seed = 1; seed <= 10; seed++) {
    const session = new MarketSession({ seed, mode: 'challenge' })
    const seen = catalog.map((_, asset) => new Set<number>())
    const volumes = catalog.map(() => 0)
    const system = catalog.map(() => 0)
    const close = catalog.map(item => item.referencePrice)
    const feesAtStart = session.snapshot().economy.taxBps
    let sequence = session.snapshot().lastEventSeq
    let quiet = 0
    let refreshWindowEndsAt = -1
    for (let tick = 1; tick <= CHALLENGE_TICKS; tick++) {
      session.advance(1)
      const page = session.readEvents(session.runId, sequence)
      assert.equal(page.status, 'ok')
      sequence = page.lastEventSeq
      if (page.events.some(event => event.type === 'CONTACT_REFRESH')) refreshWindowEndsAt = tick + 6
      let traded = false
      for (const event of page.events) {
        assert.notEqual(event.type, 'EVENT_STARTED')
        if (event.type !== 'TRADE') continue
        const { buyer, seller, assetId, price, qty } = event.payload
        const asset = catalog.findIndex(({ id }) => id === assetId)
        assert.ok(asset >= 0)
        assert.notEqual(buyer, seller)
        if (event.payload.system) {
          system[asset] += qty
          continue
        }
        close[asset] = price
        traded = true
        volumes[asset] += qty
        const reference = catalog[asset].referencePrice
        totalNaturalUnits += qty
        const inBand = Math.abs(price - reference) * 100 <= reference * 10
        if (inBand) withinNormalPriceBand += qty
        if (tick <= refreshWindowEndsAt) {
          nearRefreshNaturalUnits += qty
          if (inBand) nearRefreshWithinBand += qty
        }
        seen[asset].add(Math.floor((tick - 1) / length[asset]))
      }
      if (!traded) quiet++
    }
    const finished = session.snapshot()
    assert.equal(finished.ended, true)
    assert.equal(finished.mode, 'challenge')
    assert.equal(finished.lastEventSeq, sequence)
    assert.equal(finished.manualEventsTriggered, false)
    assert.equal(finished.defaultTickIntervalMs, DEFAULT_TICK_INTERVAL_MS)
    assert.equal(finished.economy.taxBps, feesAtStart)
    assert.equal(finished.leaderboard.total, NPC_COUNT + 1)
    assert.equal(finished.activeEvents.length, 0)
    for (const [asset, { id }] of catalog.entries()) {
      assert.equal(finished.markets[id].naturalVolume, volumes[asset])
      assert.equal(finished.markets[id].systemVolume, system[asset])
      assert.equal(finished.markets[id].price, close[asset])
      covered[asset] += seen[asset].size
    }
    quietTicks.push(quiet)
    session.audit()
  }
  assert.ok(quietTicks.every((ticks) => ticks > 0), JSON.stringify(quietTicks))
  for (const [asset, { id, tier }] of catalog.entries()) {
    const target = (tier === 1 ? 0.9 : 0.8) * 10 * CHALLENGE_TICKS / length[asset]
    assert.ok(covered[asset] >= target, `${id} had ${covered[asset]} naturally traded windows`)
  }
  assert.ok(withinNormalPriceBand > totalNaturalUnits * 0.95, 'ordinary fill prices cluster within 10% of reference')
  assert.ok(nearRefreshNaturalUnits > 0)
  assert.ok(nearRefreshWithinBand > nearRefreshNaturalUnits * 0.95, 'real prices near offer refreshes stay in the ordinary range')
  console.log(JSON.stringify({ naturalWindows: covered, quietTicks, totalNaturalUnits, withinNormalPriceBand,
    nearRefreshNaturalUnits, nearRefreshWithinBand }))
})

test('manual surge and shortage affect the next supply batch, then expire without touching prior stock', () => {
  const plain = new MarketSession({ seed: 42 })
  const short = new MarketSession({ seed: 42 })
  const surge = new MarketSession({ seed: 42 })
  const assetId = 'circuit_board'
  const initial = plain.snapshot().player.stock[assetId]
  const trigger = (session: MarketSession, event: 'SHORTAGE' | 'SUPPLY_SURGE') =>
    sender(session)({ type: 'TRIGGER_EVENT', payload: { event, assetId } })
  assert.ok(trigger(short, 'SHORTAGE').ok)
  assert.ok(trigger(surge, 'SUPPLY_SURGE').ok)
  assert.equal(short.snapshot().player.stock[assetId], initial)
  assert.equal(short.snapshot().tick, 0)
  for (const session of [plain, short, surge]) session.advance(SUPPLY_INTERVAL)
  const normalOutput = plain.snapshot().economy.produced[assetId]
  // NPC barter outputs can coexist with supply; compare same-seed production, not net holdings.
  const shortOutput = short.snapshot().economy.produced[assetId]
  assert.ok(normalOutput > 0)
  assert.ok(shortOutput < normalOutput)
  assert.ok(surge.snapshot().economy.produced[assetId] > normalOutput)
  short.advance(SUPPLY_INTERVAL)
  assert.ok(short.snapshot().economy.produced[assetId] > shortOutput)
  assert.equal(short.snapshot().activeEvents.length, 0)
  assert.equal(short.exportReplay().manualEventsTriggered, true)
  assert.equal(plain.exportReplay().manualEventsTriggered, false)
  for (const session of [plain, short, surge]) session.audit()
})

test('the rush buyer consumes actual goods using public funds while ordinary activity stays separately counted', () => {
  const session = new MarketSession({ seed: 42, mode: 'sandbox' })
  const send = sender(session)
  const assetId = 'field_medkit'
  const opening = session.snapshot()
  assert.ok(send({ type: 'TRIGGER_EVENT', payload: { event: 'RUSH_BUYOUT', assetId } }).ok)
  const rush = session.snapshot()
  assert.ok(rush.markets[assetId].systemVolume > opening.markets[assetId].systemVolume)
  assert.equal(rush.markets[assetId].naturalVolume, opening.markets[assetId].naturalVolume)
  assert.equal(rush.economy.consumed[assetId] - opening.economy.consumed[assetId],
    rush.markets[assetId].systemVolume - opening.markets[assetId].systemVolume)
  assert.ok(rush.economy.publicCash < opening.economy.publicCash)
  assert.equal(rush.economy.money, opening.economy.money)
  session.advance(36)
  assert.ok(session.snapshot().activeEvents.every(({ event }) => event !== 'RUSH_BUYOUT'))
  session.audit()
})

test('patient NPCs use finite public clearance bids when a sandbox becomes crowded', () => {
  const session = new MarketSession({ seed: 2, mode: 'sandbox' })
  const recovered = (snapshot: ReturnType<MarketSession['snapshot']>) =>
    Object.values(snapshot.markets).reduce((sum, market) => sum + market.systemVolume, 0)
  const initial = session.snapshot()
  session.advance(480)
  const middle = session.snapshot()
  session.advance(480)
  const after = session.snapshot()
  assert.ok(recovered(middle) > 0)
  assert.ok(recovered(after) > recovered(middle))
  assert.ok(after.economy.publicCash < initial.economy.publicCash)
  assert.ok(after.economy.publicCash >= 0)
  assert.equal(after.economy.money, initial.economy.money)
  assert.ok(after.stats.skippedDrops > 0)
  assert.equal(after.manualEventsTriggered, false)
  session.audit()
})

test('only the human can invoke disasters or tax/refresh controls, and old listings keep their tax', () => {
  const session = new MarketSession({ seed: 42, mode: 'sandbox', ai: true })
  const send = sender(session)
  const initial = session.snapshot()
  const event = { type: 'TRIGGER_EVENT', payload: { event: 'TEMP_TAX' } } as const
  for (const action of [event, { type: 'SET_TAX', payload: { bps: 200 } },
    { type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } }] as const) {
    assert.equal(send(action, 'ai').reason, 'forbidden')
    assert.equal(session.snapshot(), initial)
  }
  assert.ok(send({ type: 'LIST_ITEMS', payload: { assetId: 'field_medkit', qty: 1, price: 850 } }).ok)
  assert.ok(send(event).ok)
  assert.ok(send({ type: 'LIST_ITEMS', payload: { assetId: 'ballistic_vest', qty: 1, price: 6000 } }).ok)
  assert.deepEqual(session.snapshot().player.orders.map(({ taxBps }) => taxBps).sort((a, b) => a - b), [100, 300])
  assert.ok(send({ type: 'SET_TAX', payload: { bps: 200 } }).ok)
  session.advance(36)
  assert.equal(session.snapshot().economy.taxBps, 200)
  assert.equal(session.snapshot().manualEventsTriggered, true)
  assert.ok(send({ type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } }).ok)
  session.audit()
})

test('barter applies the fee and compression atomically, restores quota on refresh and rejects stale quotes', () => {
  const session = new MarketSession()
  const send = sender(session)
  const offer = session.snapshot().contacts[0]
  assert.equal(offer.id, 'barter_ap_ammo')
  const before = session.snapshot()
  const redeem = () => send({ type: 'BARTER', payload: { offerId: offer.id, offerRevision: offer.revision } })
  assert.ok(redeem().ok)
  const exchanged = session.snapshot()
  assert.equal(exchanged.player.cash, before.player.cash - offer.cashFee)
  assert.equal(exchanged.economy.taxPool, before.economy.taxPool + offer.cashFee)
  assert.equal(exchanged.economy.money, before.economy.money)
  assert.equal(exchanged.player.warehouse.totalQuotaUsed, before.player.warehouse.totalQuotaUsed - 3)
  assert.ok(redeem().ok)
  assert.ok(redeem().ok)
  const full = session.snapshot()
  assert.equal(redeem().reason, 'barterLimit')
  assert.deepEqual(session.snapshot().economy, full.economy)
  assert.deepEqual(session.snapshot().player.warehouse, full.player.warehouse)
  session.advance(offer.nextTick - 1)
  assert.equal(session.snapshot().contacts[0].remaining.player, 0)
  session.advance(1)
  assert.equal(session.snapshot().contacts[0].remaining.player, 3)
  assert.equal(redeem().reason, 'staleOffer')
  session.audit()
})
